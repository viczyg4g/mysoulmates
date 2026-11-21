import React, { useState, useEffect, useRef } from 'react';
import {
  Layers,
  Plus,
  Star,
  Check,
  AlertTriangle,
  AlertCircle,
  RefreshCw,
  X,
  ChevronUp,
  ChevronDown,
  GripVertical,
  Trash2,
  Users,
  CreditCard,
  Eye,
  CheckCircle2,
  Clock
} from 'lucide-react';
import { getAdminPlans, updateAdminPlan, createAdminPlan, reorderAdminPlans } from '../../services/adminService';
import { AdminPlan, UpdatePlanInput, CreatePlanInput } from '../../types/admin';
import { formatNaira } from '../../utils/format';

export const AdminPlansPage: React.FC = () => {
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Editor drawer state
  const [editingPlan, setEditingPlan] = useState<AdminPlan | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Form Fields
  const [name, setName] = useState('');
  const [tagline, setTagline] = useState('');
  const [badge, setBadge] = useState('');
  const [headline, setHeadline] = useState('');
  const [priceNgn, setPriceNgn] = useState<number>(5000);
  const [features, setFeatures] = useState<string[]>(['']);
  const [finePrint, setFinePrint] = useState('');
  const [isUnlimitedDuration, setIsUnlimitedDuration] = useState(false);
  const [durationDays, setDurationDays] = useState<number>(30);
  const [isUnlimitedMatches, setIsUnlimitedMatches] = useState(false);
  const [matchLimit, setMatchLimit] = useState<number>(3);
  const [isNoWeeklyCap, setIsNoWeeklyCap] = useState(false);
  const [weeklyIntroCap, setWeeklyIntroCap] = useState<number>(1);
  const [sortOrder, setSortOrder] = useState<number>(0);
  const [isFeatured, setIsFeatured] = useState(false);
  const [isActive, setIsActive] = useState(false);

  // Confirmation modal state before save
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [allowanceConfirmed, setAllowanceConfirmed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Drag & reorder state
  const [isReordering, setIsReordering] = useState(false);
  const [reorderToast, setReorderToast] = useState<string | null>(null);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [draggedPlanId, setDraggedPlanId] = useState<string | null>(null);
  const [dropTargetPlanId, setDropTargetPlanId] = useState<string | null>(null);
  const [isTouchDragging, setIsTouchDragging] = useState(false);

  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const dropTargetRef = useRef<string | null>(null);
  const lastDragEndedAtRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const touchStateRef = useRef<{
    planId: string;
    startX: number;
    startY: number;
    active: boolean;
    holdTimer: number | null;
  } | null>(null);

  const loadPlans = async () => {
    setIsLoading(true);
    setError(null);
    const res = await getAdminPlans();
    if (res.error) {
      setError(res.error);
    } else if (res.data?.plans) {
      setPlans(res.data.plans);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadPlans();
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (touchStateRef.current?.holdTimer) {
        window.clearTimeout(touchStateRef.current.holdTimer);
      }
    };
  }, []);

  const showSuccessToast = (message: string) => {
    setReorderToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setReorderToast(null);
    }, 4000);
  };

  const commitReorder = async (nextPlans: AdminPlan[], previousPlans: AdminPlan[]) => {
    if (isReordering) return;
    setPlans(nextPlans);
    setIsReordering(true);
    setReorderError(null);
    setReorderToast(null);

    const orderedIds = nextPlans.map((p) => p.id);
    const res = await reorderAdminPlans(orderedIds);

    if (res.error || !res.data?.ok) {
      setPlans(previousPlans);
      if (res.error === 'plans_changed' || res.status === 409) {
        setReorderError('The plans changed elsewhere. The list was reloaded.');
        setIsReordering(false);
        await loadPlans();
        return;
      }
      setReorderError(res.error || 'Could not save the new plan order. The previous order was restored.');
      setIsReordering(false);
      return;
    }

    setIsReordering(false);
    showSuccessToast('Order saved. Customers now see this order.');
  };

  const movePlanByOffset = (index: number, delta: -1 | 1) => {
    if (isReordering) return;
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= plans.length) return;
    const next = [...plans];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    void commitReorder(next, plans);
  };

  const movePlanByIds = (fromId: string, toId: string) => {
    if (isReordering || fromId === toId) return;
    const fromIdx = plans.findIndex((p) => p.id === fromId);
    const toIdx = plans.findIndex((p) => p.id === toId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
    const next = [...plans];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    void commitReorder(next, plans);
  };

  const findCardAtPoint = (clientX: number, clientY: number): string | null => {
    for (const plan of plans) {
      const el = cardRefs.current.get(plan.id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (
        clientX >= rect.left - 12 &&
        clientX <= rect.right + 12 &&
        clientY >= rect.top - 12 &&
        clientY <= rect.bottom + 12
      ) {
        return plan.id;
      }
    }
    return null;
  };

  const handleHandlePointerDown = (planId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (isReordering || e.pointerType === 'mouse') return;
    e.stopPropagation();

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }

    if (touchStateRef.current?.holdTimer) {
      window.clearTimeout(touchStateRef.current.holdTimer);
    }

    const holdTimer = window.setTimeout(() => {
      if (touchStateRef.current && touchStateRef.current.planId === planId) {
        touchStateRef.current.active = true;
        setIsTouchDragging(true);
        setDraggedPlanId(planId);
        dropTargetRef.current = null;
        setDropTargetPlanId(null);
      }
    }, 150);

    touchStateRef.current = {
      planId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      holdTimer,
    };
  };

  const handleHandlePointerMove = (planId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') return;
    const state = touchStateRef.current;
    if (!state || state.planId !== planId) return;

    if (!state.active) {
      const dx = Math.abs(e.clientX - state.startX);
      const dy = Math.abs(e.clientY - state.startY);
      if (dx > 6 || dy > 6) {
        if (state.holdTimer) {
          window.clearTimeout(state.holdTimer);
          state.holdTimer = null;
        }
        state.active = true;
        setIsTouchDragging(true);
        setDraggedPlanId(planId);
      } else {
        return;
      }
    }

    const hoveredId = findCardAtPoint(e.clientX, e.clientY);
    const nextTarget = hoveredId && hoveredId !== planId ? hoveredId : null;
    if (dropTargetRef.current !== nextTarget) {
      dropTargetRef.current = nextTarget;
      setDropTargetPlanId(nextTarget);
    }
  };

  const finishTouchDrag = (planId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') return;
    e.stopPropagation();

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if pointer capture already released
    }

    const state = touchStateRef.current;
    if (state?.holdTimer) {
      window.clearTimeout(state.holdTimer);
    }

    const wasActive = Boolean(state?.active && state.planId === planId);
    const targetId = dropTargetRef.current;

    touchStateRef.current = null;
    dropTargetRef.current = null;
    setIsTouchDragging(false);
    setDraggedPlanId(null);
    setDropTargetPlanId(null);

    if (wasActive) {
      lastDragEndedAtRef.current = Date.now();
      if (targetId && targetId !== planId) {
        movePlanByIds(planId, targetId);
      }
    }
  };

  const openEdit = (plan: AdminPlan) => {
    setEditingPlan(plan);
    setIsCreating(false);
    setName(plan.name || '');
    setTagline(plan.tagline || '');
    setBadge(plan.badge || '');
    setHeadline(plan.headline || '');
    setPriceNgn(Number(plan.price_ngn) || 1000);
    setFeatures(plan.features && plan.features.length > 0 ? [...plan.features] : ['']);
    setFinePrint(plan.fine_print || '');

    if (plan.duration_days === null) {
      setIsUnlimitedDuration(true);
      setDurationDays(30);
    } else {
      setIsUnlimitedDuration(false);
      setDurationDays(plan.duration_days);
    }

    if (plan.match_limit === null) {
      setIsUnlimitedMatches(true);
      setMatchLimit(5);
    } else {
      setIsUnlimitedMatches(false);
      setMatchLimit(plan.match_limit);
    }

    if (plan.weekly_intro_cap === null) {
      setIsNoWeeklyCap(true);
      setWeeklyIntroCap(1);
    } else {
      setIsNoWeeklyCap(false);
      setWeeklyIntroCap(plan.weekly_intro_cap);
    }

    setSortOrder(plan.sort_order ?? 0);
    setIsFeatured(Boolean(plan.is_featured));
    setIsActive(Boolean(plan.is_active));
    setSaveError(null);
    setAllowanceConfirmed(false);
    setShowConfirmModal(false);
  };

  const openCreate = () => {
    setEditingPlan(null);
    setIsCreating(true);
    setName('');
    setTagline('');
    setBadge('');
    setHeadline('');
    setPriceNgn(5000);
    setFeatures(['Curated matching introductions', 'Confidential desk consultation']);
    setFinePrint('');
    setIsUnlimitedDuration(false);
    setDurationDays(30);
    setIsUnlimitedMatches(false);
    setMatchLimit(3);
    setIsNoWeeklyCap(false);
    setWeeklyIntroCap(1);
    setSortOrder(plans.length * 10);
    setIsFeatured(false);
    setIsActive(false); // Forced false on new plans
    setSaveError(null);
    setAllowanceConfirmed(false);
    setShowConfirmModal(false);
  };

  const closeDrawer = () => {
    setEditingPlan(null);
    setIsCreating(false);
    setShowConfirmModal(false);
    setSaveError(null);
  };

  // Feature list manipulation
  const addFeature = () => {
    if (features.length < 10) {
      setFeatures([...features, '']);
    }
  };

  const updateFeature = (index: number, val: string) => {
    const next = [...features];
    next[index] = val;
    setFeatures(next);
  };

  const removeFeature = (index: number) => {
    if (features.length > 1) {
      setFeatures(features.filter((_, i) => i !== index));
    }
  };

  const moveFeature = (index: number, dir: 'up' | 'down') => {
    const targetIndex = dir === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= features.length) return;
    const next = [...features];
    const temp = next[index];
    next[index] = next[targetIndex];
    next[targetIndex] = temp;
    setFeatures(next);
  };

  // Client Validation before showing confirmation
  const handlePreSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);

    const cleanName = name.trim();
    if (cleanName.length < 2 || cleanName.length > 40) {
      setSaveError('Name must be between 2 and 40 characters.');
      return;
    }

    const cleanHeadline = headline.trim();
    if (cleanHeadline.length < 2 || cleanHeadline.length > 80) {
      setSaveError('Headline must be between 2 and 80 characters.');
      return;
    }

    const price = Number(priceNgn);
    if (isNaN(price) || price < 1000 || price > 1000000) {
      setSaveError('Price must be between ₦1,000 and ₦1,000,000.');
      return;
    }

    const cleanFeatures = features.map(f => f.trim()).filter(Boolean);
    if (cleanFeatures.length < 1 || cleanFeatures.length > 10) {
      setSaveError('Please add between 1 and 10 features (3-120 characters each).');
      return;
    }

    for (const f of cleanFeatures) {
      if (f.length < 3 || f.length > 120) {
        setSaveError(`Feature "${f}" must be between 3 and 120 characters.`);
        return;
      }
    }

    // Check if limits changed on existing plan
    setAllowanceConfirmed(false);
    setShowConfirmModal(true);
  };

  // Determine what has changed
  const getChangeSummary = () => {
    if (!editingPlan) return null;

    const changes = {
      priceChanged: Number(editingPlan.price_ngn) !== Number(priceNgn),
      oldPrice: Number(editingPlan.price_ngn),
      newPrice: Number(priceNgn),
      limitsChanged:
        (editingPlan.duration_days !== (isUnlimitedDuration ? null : durationDays)) ||
        (editingPlan.match_limit !== (isUnlimitedMatches ? null : matchLimit)) ||
        (editingPlan.weekly_intro_cap !== (isNoWeeklyCap ? null : weeklyIntroCap)),
      deactivating: editingPlan.is_active && !isActive,
      activating: !editingPlan.is_active && isActive,
      featuredChanged: editingPlan.is_featured !== isFeatured,
    };

    return changes;
  };

  // Execute actual Save
  const handleConfirmSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setSaveError(null);

    const cleanFeatures = features.map(f => f.trim()).filter(Boolean);
    const duration = isUnlimitedDuration ? null : durationDays;
    const match = isUnlimitedMatches ? null : matchLimit;
    const weekly = isNoWeeklyCap ? null : weeklyIntroCap;

    if (isCreating) {
      const payload: CreatePlanInput = {
        name: name.trim(),
        tagline: tagline.trim() || null,
        badge: badge.trim() || null,
        headline: headline.trim(),
        price_ngn: Number(priceNgn),
        features: cleanFeatures,
        fine_print: finePrint.trim() || null,
        duration_days: duration,
        match_limit: match,
        weekly_intro_cap: weekly,
        sort_order: Number(sortOrder) || 99,
        is_featured: isFeatured,
      };

      const res = await createAdminPlan(payload);
      setIsSaving(false);

      if (res.error) {
        setSaveError(res.error);
        return;
      }

      await loadPlans();
      closeDrawer();
    } else if (editingPlan) {
      const payload: UpdatePlanInput = {
        id: editingPlan.id,
        expected_updated_at: editingPlan.updated_at,
        name: name.trim(),
        tagline: tagline.trim() || null,
        badge: badge.trim() || null,
        headline: headline.trim(),
        price_ngn: Number(priceNgn),
        features: cleanFeatures,
        fine_print: finePrint.trim() || null,
        duration_days: duration,
        match_limit: match,
        weekly_intro_cap: weekly,
        sort_order: Number(sortOrder) || 0,
        is_featured: isFeatured,
        is_active: isActive,
      };

      const res = await updateAdminPlan(payload);
      setIsSaving(false);

      if (res.error) {
        if (res.error === 'stale') {
          setSaveError('This plan was changed elsewhere. Reload and try again.');
        } else if (res.error === 'last_active_plan') {
          setSaveError('At least one plan must stay active.');
        } else {
          setSaveError(res.error);
        }
        return;
      }

      await loadPlans();
      closeDrawer();
    }
  };

  const changeSummary = editingPlan ? getChangeSummary() : null;
  const requiresAllowanceCheck = Boolean(changeSummary?.limitsChanged && (editingPlan?.active_members || 0) > 0);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white rounded-2xl p-6 sm:p-7 border border-stone-200 shadow-sm">
        <div className="space-y-1">
          <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest font-mono">
            Pricing & Catalog
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-900">
            Membership Plans
          </h1>
          <p className="text-xs sm:text-sm text-stone-500">
            Configure marriage consultation pricing, allowances, and live customer card presentations.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={loadPlans}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-stone-100 hover:bg-stone-200 transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh plans list"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 text-white text-xs sm:text-sm font-semibold transition-all shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4 text-amber-300" />
            <span>New plan</span>
          </button>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs sm:text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={loadPlans}
            className="px-3 py-1 bg-white border border-rose-300 rounded-lg text-xs font-semibold hover:bg-rose-50"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading state */}
      {isLoading && (
        <div className="py-12 text-center text-xs text-stone-500">
          <div className="w-8 h-8 border-3 border-rose-900 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <span>Loading catalog plans…</span>
        </div>
      )}

      {/* Plans Grid */}
      {!isLoading && plans.length === 0 && !error && (
        <div className="bg-white rounded-2xl p-12 text-center border border-stone-200 space-y-4">
          <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-800 flex items-center justify-center mx-auto">
            <Layers className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-serif text-lg font-bold text-stone-900">No plans found</h3>
            <p className="text-xs text-stone-500 max-w-sm mx-auto">
              Create your first membership plan to start accepting marriage-ready singles.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-900 text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4 text-amber-300" />
            <span>Create Plan</span>
          </button>
        </div>
      )}

      {!isLoading && plans.length > 0 && (
        <div className="space-y-4">
          {reorderError && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs sm:text-sm flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
                <span>{reorderError}</span>
              </div>
              <button
                type="button"
                onClick={() => setReorderError(null)}
                className="p-1 text-rose-700 hover:text-rose-950 rounded-lg cursor-pointer"
                aria-label="Dismiss reorder error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {isReordering && (
            <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-700" />
              <span>Saving new plan order…</span>
            </div>
          )}

          <div
            className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 ${
              isTouchDragging ? 'select-none touch-none' : ''
            }`}
          >
            {plans.map((plan, idx) => {
              const isDragged = draggedPlanId === plan.id;
              const isDropTarget =
                draggedPlanId !== null && draggedPlanId !== plan.id && dropTargetPlanId === plan.id;
              const draggedIdx = draggedPlanId
                ? plans.findIndex((p) => p.id === draggedPlanId)
                : -1;
              const dropBefore = isDropTarget && draggedIdx > idx;
              const dropAfter = isDropTarget && draggedIdx !== -1 && draggedIdx < idx;

              return (
                <div
                  key={plan.id}
                  ref={(el) => {
                    if (el) {
                      cardRefs.current.set(plan.id, el);
                    } else {
                      cardRefs.current.delete(plan.id);
                    }
                  }}
                  draggable={!isReordering}
                  onDragStart={(e) => {
                    if (isReordering || touchStateRef.current?.active) {
                      e.preventDefault();
                      return;
                    }
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', plan.id);
                    setDraggedPlanId(plan.id);
                    dropTargetRef.current = null;
                    setDropTargetPlanId(null);
                  }}
                  onDragOver={(e) => {
                    if (isReordering || !draggedPlanId || draggedPlanId === plan.id) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dropTargetRef.current !== plan.id) {
                      dropTargetRef.current = plan.id;
                      setDropTargetPlanId(plan.id);
                    }
                  }}
                  onDragEnter={(e) => {
                    if (isReordering || !draggedPlanId || draggedPlanId === plan.id) return;
                    e.preventDefault();
                    if (dropTargetRef.current !== plan.id) {
                      dropTargetRef.current = plan.id;
                      setDropTargetPlanId(plan.id);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      if (dropTargetRef.current === plan.id) {
                        dropTargetRef.current = null;
                        setDropTargetPlanId(null);
                      }
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (isReordering) return;
                    const sourceId = draggedPlanId || e.dataTransfer.getData('text/plain');
                    setDraggedPlanId(null);
                    dropTargetRef.current = null;
                    setDropTargetPlanId(null);
                    lastDragEndedAtRef.current = Date.now();
                    if (sourceId && sourceId !== plan.id) {
                      movePlanByIds(sourceId, plan.id);
                    }
                  }}
                  onDragEnd={() => {
                    lastDragEndedAtRef.current = Date.now();
                    setDraggedPlanId(null);
                    dropTargetRef.current = null;
                    setDropTargetPlanId(null);
                  }}
                  onClick={() => {
                    if (
                      isReordering ||
                      draggedPlanId ||
                      Date.now() - lastDragEndedAtRef.current < 250
                    ) {
                      return;
                    }
                    openEdit(plan);
                  }}
                  className={`relative bg-white rounded-2xl p-6 border transition-all duration-200 cursor-pointer flex flex-col justify-between hover:shadow-md ${
                    isDragged
                      ? 'opacity-55 scale-[0.98] border-amber-400 ring-2 ring-amber-400 shadow-lg'
                      : isDropTarget
                      ? 'border-rose-700 ring-2 ring-rose-700 bg-rose-50/30 shadow-md'
                      : plan.is_featured
                      ? 'border-amber-400 ring-1 ring-amber-400/30'
                      : 'border-stone-200 hover:border-stone-300'
                  }`}
                >
                  {/* Drop Indicator Bar & Label */}
                  {isDropTarget && (
                    <>
                      <div
                        className={`pointer-events-none absolute inset-x-3 h-1 rounded-full bg-rose-700 ${
                          dropBefore ? '-top-1.5' : dropAfter ? '-bottom-1.5' : '-top-1.5'
                        }`}
                      />
                      <div className="pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2 z-10 px-2.5 py-0.5 rounded-md bg-rose-900 text-white text-[11px] font-semibold shadow-sm whitespace-nowrap">
                        Drop here (#{idx + 1})
                      </div>
                    </>
                  )}

                  <div>
                    {/* Reorder Controls Bar */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-stone-100"
                    >
                      <div className="flex items-center gap-2">
                        <div
                          role="img"
                          aria-label={`Drag handle for ${plan.name}`}
                          title={isReordering ? 'Saving order…' : 'Drag to reorder'}
                          onPointerDown={(e) => handleHandlePointerDown(plan.id, e)}
                          onPointerMove={(e) => handleHandlePointerMove(plan.id, e)}
                          onPointerUp={(e) => finishTouchDrag(plan.id, e)}
                          onPointerCancel={(e) => finishTouchDrag(plan.id, e)}
                          className={`min-w-[44px] min-h-[44px] -ml-2 px-2 rounded-xl flex items-center justify-center touch-none select-none transition-colors ${
                            isReordering
                              ? 'text-stone-300 cursor-not-allowed'
                              : 'text-stone-500 hover:text-stone-900 hover:bg-stone-100 cursor-grab active:cursor-grabbing'
                          }`}
                        >
                          <GripVertical className="w-5 h-5" />
                        </div>

                        <span
                          aria-label={`Position ${idx + 1}`}
                          className="inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-lg bg-stone-100 border border-stone-200 text-stone-800 font-mono text-xs font-bold"
                        >
                          {idx + 1}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            movePlanByOffset(idx, -1);
                          }}
                          disabled={idx === 0 || isReordering}
                          aria-label={`Move ${plan.name} up`}
                          title="Move up"
                          className="w-8 h-8 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-600 hover:text-stone-900 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-rose-900"
                        >
                          <ChevronUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            movePlanByOffset(idx, 1);
                          }}
                          disabled={idx === plans.length - 1 || isReordering}
                          aria-label={`Move ${plan.name} down`}
                          title="Move down"
                          className="w-8 h-8 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-600 hover:text-stone-900 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-rose-900"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Header chips */}
                    <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    {plan.is_active ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200">
                        Inactive
                      </span>
                    )}

                    {plan.badge && (
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-900 bg-amber-100/80 px-2.5 py-0.5 rounded-md">
                        {plan.badge}
                      </span>
                    )}
                  </div>

                  {plan.is_featured && (
                    <div className="flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                      <Star className="w-3.5 h-3.5 fill-amber-400 stroke-amber-500" />
                      <span>Featured</span>
                    </div>
                  )}
                </div>

                {/* Name & Headline */}
                <div className="space-y-1 mb-4">
                  <h3 className="font-serif text-xl font-bold text-stone-900">
                    {plan.name}
                  </h3>
                  {plan.tagline && (
                    <p className="text-xs font-semibold text-rose-900">
                      {plan.tagline}
                    </p>
                  )}
                  <p className="text-xs text-stone-500 line-clamp-2">
                    {plan.headline}
                  </p>
                </div>

                {/* Price Display */}
                <div className="py-3 border-y border-stone-100 mb-4">
                  <div className="font-serif text-2xl sm:text-3xl font-bold text-stone-950">
                    {formatNaira(plan.price_ngn)}
                  </div>
                  <p className="text-[11px] text-stone-500 font-medium mt-0.5">
                    {plan.duration_days !== null
                      ? `${plan.duration_days} days validity`
                      : 'Lifetime (no fixed end date)'}
                    {' · '}
                    {plan.match_limit !== null
                      ? `${plan.match_limit} matches`
                      : 'Unlimited matches'}
                  </p>
                </div>

                {/* Features Snippet */}
                <ul className="space-y-1.5 text-xs text-stone-600 mb-4">
                  {plan.features.slice(0, 3).map((feat, i) => (
                    <li key={i} className="flex items-start gap-2 truncate">
                      <Check className="w-3.5 h-3.5 text-rose-900 shrink-0 mt-0.5" />
                      <span className="truncate">{feat}</span>
                    </li>
                  ))}
                  {plan.features.length > 3 && (
                    <li className="text-[11px] text-stone-400 font-medium pl-5">
                      +{plan.features.length - 3} more included
                    </li>
                  )}
                </ul>
              </div>

              {/* Bottom Member Metrics */}
              <div className="pt-3 border-t border-stone-100 flex items-center justify-between text-xs text-stone-500">
                <div className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-stone-400" />
                  <span>
                    <strong className="text-stone-900">{plan.active_members}</strong> active
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-stone-400" />
                  <span>
                    <strong className="text-stone-900">{plan.paid_count}</strong> paid
                  </span>
                </div>
              </div>
            </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DRAWER / MODAL: PLAN EDITOR & LIVE PREVIEW                                */}
      {/* ========================================================================= */}
      {(editingPlan || isCreating) && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-3xl bg-white h-full shadow-2xl flex flex-col overflow-hidden">
            {/* Drawer Header */}
            <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-stone-50/50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-rose-900 text-amber-300 flex items-center justify-center">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-serif text-lg font-bold text-stone-900">
                    {isCreating ? 'Create Membership Plan' : `Edit: ${editingPlan?.name}`}
                  </h2>
                  <p className="text-[11px] text-stone-500">
                    {isCreating
                      ? 'New plans are created inactive until you turn them on'
                      : `Slug: ${editingPlan?.slug} · Sort Order: ${editingPlan?.sort_order}`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeDrawer}
                className="p-2 text-stone-400 hover:text-stone-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body: Form (left) + Live Customer Preview (right/below) */}
            <div className="flex-1 overflow-y-auto p-6 space-y-8">
              {saveError && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs sm:text-sm flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold block mb-0.5">Could not save plan</strong>
                    <span>{saveError}</span>
                  </div>
                </div>
              )}

              <form id="plan-form" onSubmit={handlePreSave} className="space-y-6">
                {/* Section 1: Basic Identity */}
                <div className="space-y-4">
                  <h3 className="text-xs font-semibold text-stone-600 uppercase tracking-wider font-mono">
                    1. Identity & Badges
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-stone-700">Plan Name *</label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. Starter Flame"
                        maxLength={40}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:ring-2 focus:ring-rose-900 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-stone-700">Badge (Optional)</label>
                      <input
                        type="text"
                        value={badge}
                        onChange={(e) => setBadge(e.target.value)}
                        placeholder="e.g. Most Popular, 30-Day"
                        maxLength={24}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:ring-2 focus:ring-rose-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-stone-700">Tagline (Optional)</label>
                      <input
                        type="text"
                        value={tagline}
                        onChange={(e) => setTagline(e.target.value)}
                        placeholder="e.g. Intentional matching introduction"
                        maxLength={80}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:ring-2 focus:ring-rose-900 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-stone-700">Headline *</label>
                      <input
                        type="text"
                        required
                        value={headline}
                        onChange={(e) => setHeadline(e.target.value)}
                        placeholder="e.g. For serious singles starting their matrimonial journey"
                        maxLength={80}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:ring-2 focus:ring-rose-900 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 2: Pricing & Sorting */}
                <div className="space-y-4 pt-4 border-t border-stone-100">
                  <h3 className="text-xs font-semibold text-stone-600 uppercase tracking-wider font-mono">
                    2. Pricing & Ordering
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-stone-700">
                        Price (₦ Naira) *
                      </label>
                      <input
                        type="number"
                        required
                        min={1000}
                        max={1000000}
                        step={100}
                        value={priceNgn}
                        onChange={(e) => setPriceNgn(Number(e.target.value))}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:ring-2 focus:ring-rose-900 focus:outline-none font-mono"
                      />
                      <span className="text-[11px] text-stone-500">
                        Between ₦1,000 and ₦1,000,000
                      </span>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-stone-700">
                        Sort Order (0-99)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={99}
                        value={sortOrder}
                        onChange={(e) => setSortOrder(Number(e.target.value))}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:ring-2 focus:ring-rose-900 focus:outline-none font-mono"
                      />
                      <span className="text-[11px] text-stone-500">
                        Lower number displays first
                      </span>
                    </div>
                  </div>
                </div>

                {/* Section 3: Allowances & Caps */}
                <div className="space-y-4 pt-4 border-t border-stone-100">
                  <h3 className="text-xs font-semibold text-stone-600 uppercase tracking-wider font-mono">
                    3. Match Allowances & Duration
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {/* Duration Days */}
                    <div className="space-y-2 p-3 bg-stone-50 rounded-xl border border-stone-200">
                      <label className="text-xs font-semibold text-stone-700 block">
                        Validity Duration
                      </label>
                      <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isUnlimitedDuration}
                          onChange={(e) => setIsUnlimitedDuration(e.target.checked)}
                          className="rounded text-rose-900 focus:ring-rose-900"
                        />
                        <span>No fixed end date</span>
                      </label>
                      {!isUnlimitedDuration && (
                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="number"
                            min={1}
                            max={3650}
                            value={durationDays}
                            onChange={(e) => setDurationDays(Number(e.target.value))}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 text-xs font-mono"
                          />
                          <span className="text-xs text-stone-500">days</span>
                        </div>
                      )}
                    </div>

                    {/* Match Limit */}
                    <div className="space-y-2 p-3 bg-stone-50 rounded-xl border border-stone-200">
                      <label className="text-xs font-semibold text-stone-700 block">
                        Match Limit
                      </label>
                      <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isUnlimitedMatches}
                          onChange={(e) => setIsUnlimitedMatches(e.target.checked)}
                          className="rounded text-rose-900 focus:ring-rose-900"
                        />
                        <span>Unlimited</span>
                      </label>
                      {!isUnlimitedMatches && (
                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="number"
                            min={1}
                            max={1000}
                            value={matchLimit}
                            onChange={(e) => setMatchLimit(Number(e.target.value))}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 text-xs font-mono"
                          />
                          <span className="text-xs text-stone-500">intros</span>
                        </div>
                      )}
                    </div>

                    {/* Weekly Cap */}
                    <div className="space-y-2 p-3 bg-stone-50 rounded-xl border border-stone-200">
                      <label className="text-xs font-semibold text-stone-700 block">
                        Weekly Cap
                      </label>
                      <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isNoWeeklyCap}
                          onChange={(e) => setIsNoWeeklyCap(e.target.checked)}
                          className="rounded text-rose-900 focus:ring-rose-900"
                        />
                        <span>No weekly cap</span>
                      </label>
                      {!isNoWeeklyCap && (
                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={weeklyIntroCap}
                            onChange={(e) => setWeeklyIntroCap(Number(e.target.value))}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 text-xs font-mono"
                          />
                          <span className="text-xs text-stone-500">/week</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 4: Features List */}
                <div className="space-y-3 pt-4 border-t border-stone-100">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-stone-600 uppercase tracking-wider font-mono">
                      4. Features ({features.length}/10)
                    </h3>
                    <button
                      type="button"
                      onClick={addFeature}
                      disabled={features.length >= 10}
                      className="inline-flex items-center gap-1 text-xs text-rose-900 hover:text-rose-950 font-semibold cursor-pointer disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add feature</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    {features.map((feature, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <div className="flex flex-col">
                          <button
                            type="button"
                            onClick={() => moveFeature(idx, 'up')}
                            disabled={idx === 0}
                            className="p-0.5 text-stone-400 hover:text-stone-700 disabled:opacity-20 cursor-pointer"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveFeature(idx, 'down')}
                            disabled={idx === features.length - 1}
                            className="p-0.5 text-stone-400 hover:text-stone-700 disabled:opacity-20 cursor-pointer"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <input
                          type="text"
                          required
                          value={feature}
                          onChange={(e) => updateFeature(idx, e.target.value)}
                          placeholder="Feature description (3-120 chars)"
                          maxLength={120}
                          className="flex-1 px-3 py-2 rounded-lg border border-stone-300 text-xs focus:ring-2 focus:ring-rose-900 focus:outline-none"
                        />

                        <button
                          type="button"
                          onClick={() => removeFeature(idx)}
                          disabled={features.length <= 1}
                          className="p-1.5 text-rose-600 hover:text-rose-900 hover:bg-rose-50 rounded-lg disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Section 5: Fine Print & Status Switches */}
                <div className="space-y-4 pt-4 border-t border-stone-100">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-700">
                      Fine Print (Optional, max 300 chars)
                    </label>
                    <textarea
                      rows={2}
                      value={finePrint}
                      onChange={(e) => setFinePrint(e.target.value)}
                      placeholder="e.g. Profile evaluations conducted by senior matchmakers within 48 hours."
                      maxLength={300}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs focus:ring-2 focus:ring-rose-900 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                    {/* Active Switch */}
                    <div className="flex items-center justify-between p-3.5 rounded-xl border border-stone-200 bg-stone-50">
                      <div>
                        <span className="text-xs font-bold text-stone-900 block">
                          Active Status
                        </span>
                        <span className="text-[11px] text-stone-500">
                          {isCreating
                            ? 'New plans start inactive by default'
                            : isActive
                            ? 'Visible on public payment page'
                            : 'Hidden from public visitors'}
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={isActive}
                        onChange={(e) => setIsActive(e.target.checked)}
                        disabled={isCreating} // Forced inactive initially
                        className="w-5 h-5 rounded text-rose-900 focus:ring-rose-900 cursor-pointer disabled:opacity-40"
                      />
                    </div>

                    {/* Featured Switch */}
                    <div className="flex items-center justify-between p-3.5 rounded-xl border border-stone-200 bg-stone-50">
                      <div>
                        <span className="text-xs font-bold text-stone-900 block">
                          Featured Plan
                        </span>
                        <span className="text-[11px] text-stone-500">
                          Highlight with golden border
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={isFeatured}
                        onChange={(e) => setIsFeatured(e.target.checked)}
                        className="w-5 h-5 rounded text-rose-900 focus:ring-rose-900 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 6: LIVE CUSTOMER CARD PREVIEW */}
                <div className="pt-4 border-t border-stone-200 space-y-3">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-amber-700" />
                    <h3 className="text-xs font-semibold text-stone-900 uppercase tracking-wider font-mono">
                      Live Customer Preview
                    </h3>
                  </div>

                  <div className="bg-[#FAF7F5] p-5 rounded-2xl border border-stone-200 flex justify-center">
                    {/* Faithful customer plan card */}
                    <div
                      className={`w-full max-w-sm rounded-2xl p-6 flex flex-col justify-between transition-all bg-white ${
                        isFeatured
                          ? 'border-2 border-amber-400 shadow-md'
                          : 'border border-stone-200 shadow-sm'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-3 min-h-[24px]">
                        {badge ? (
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-900 bg-amber-100/80 px-2.5 py-0.5 rounded-md">
                            {badge}
                          </span>
                        ) : (
                          <span />
                        )}
                        <div className="w-5 h-5 rounded-full border border-stone-300 bg-stone-50 flex items-center justify-center">
                          <div className="w-2 h-2 rounded-full bg-rose-900" />
                        </div>
                      </div>

                      <div className="space-y-1.5 mb-4">
                        <h4 className="font-serif text-xl font-bold text-stone-950">
                          {name || 'Plan Title'}
                        </h4>
                        {tagline && (
                          <p className="text-xs font-semibold text-rose-900">
                            {tagline}
                          </p>
                        )}
                        <p className="text-xs text-stone-500 leading-snug">
                          {headline || 'Short headline description'}
                        </p>
                      </div>

                      <div className="py-3 border-y border-stone-100 space-y-0.5 mb-4">
                        <div className="font-serif text-3xl font-bold text-stone-950">
                          {formatNaira(priceNgn || 0)}
                        </div>
                        <p className="text-xs font-medium text-stone-500">
                          {isUnlimitedDuration
                            ? 'No fixed end date'
                            : `${durationDays}-day access`}
                        </p>
                      </div>

                      <div className="space-y-2 mb-4">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                          What&apos;s Included:
                        </p>
                        <ul className="space-y-2 text-xs text-stone-700">
                          {features.filter(Boolean).map((f, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <div className="w-4 h-4 rounded-full bg-rose-50 text-rose-900 flex items-center justify-center shrink-0 mt-0.5">
                                <Check className="w-2.5 h-2.5 stroke-[2.5]" />
                              </div>
                              <span className="leading-snug">{f}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {finePrint && (
                        <p className="text-[11px] text-stone-400 leading-tight pt-2 border-t border-stone-100">
                          {finePrint}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </form>
            </div>

            {/* Drawer Footer Actions */}
            <div className="px-6 py-4 border-t border-stone-200 bg-stone-50/50 flex items-center justify-between">
              <button
                type="button"
                onClick={closeDrawer}
                className="px-4 py-2.5 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="submit"
                form="plan-form"
                className="px-5 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 text-white text-xs sm:text-sm font-semibold transition-all shadow-sm cursor-pointer"
              >
                Continue to Review
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* CONFIRMATION STEP MODAL BEFORE SAVING                                     */}
      {/* ========================================================================= */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl p-6 sm:p-7 border border-stone-200 shadow-xl space-y-5">
            <div className="flex items-center gap-2.5 pb-2 border-b border-stone-100">
              <div className="w-8 h-8 rounded-lg bg-rose-900 text-amber-300 flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <h3 className="font-serif text-lg font-bold text-stone-900">
                Confirm Plan Updates
              </h3>
            </div>

            {/* Changes details */}
            <div className="space-y-3 text-xs text-stone-700">
              {isCreating ? (
                <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-1.5">
                  <p className="font-semibold text-stone-900">
                    Creating new plan: {name}
                  </p>
                  <p className="text-stone-500">
                    Price: {formatNaira(priceNgn)} · Created inactive.
                  </p>
                  <p className="text-amber-800 font-medium pt-1">
                    Note: Switch it on when you are ready.
                  </p>
                </div>
              ) : (
                <>
                  {/* Price change notice */}
                  {changeSummary?.priceChanged && (
                    <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-1">
                      <p className="font-bold text-stone-900">
                        {editingPlan?.name}: {formatNaira(changeSummary.oldPrice)} → {formatNaira(changeSummary.newPrice)}
                      </p>
                      <p className="text-stone-500 leading-relaxed">
                        New price applies to new purchases only. People who already paid keep what they paid.
                      </p>
                    </div>
                  )}

                  {/* Limits change amber warning */}
                  {changeSummary?.limitsChanged && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 space-y-2">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <p className="font-semibold leading-snug">
                          This changes the allowance of ALL members on this plan, including {editingPlan?.active_members || 0} current members.
                        </p>
                      </div>

                      {requiresAllowanceCheck && (
                        <label className="flex items-center gap-2 pt-2 border-t border-amber-200/80 cursor-pointer text-stone-900 font-medium">
                          <input
                            type="checkbox"
                            checked={allowanceConfirmed}
                            onChange={(e) => setAllowanceConfirmed(e.target.checked)}
                            className="rounded text-rose-900 focus:ring-rose-900"
                          />
                          <span>I understand</span>
                        </label>
                      )}
                    </div>
                  )}

                  {/* Deactivation notice */}
                  {changeSummary?.deactivating && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
                      Customers will no longer see this plan. Existing members are not affected.
                    </div>
                  )}

                  {!changeSummary?.priceChanged && !changeSummary?.limitsChanged && !changeSummary?.deactivating && (
                    <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-stone-600">
                      Content and display attributes will be updated immediately.
                    </div>
                  )}
                </>
              )}
            </div>

            {saveError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                disabled={isSaving}
                className="flex-1 py-2.5 px-4 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
              >
                Back to Edit
              </button>
              <button
                type="button"
                onClick={handleConfirmSave}
                disabled={isSaving || (requiresAllowanceCheck && !allowanceConfirmed)}
                className={`flex-1 py-2.5 px-4 rounded-xl text-white text-xs font-semibold transition-all shadow-sm flex items-center justify-center gap-2 ${
                  isSaving || (requiresAllowanceCheck && !allowanceConfirmed)
                    ? 'bg-stone-300 text-stone-500 cursor-not-allowed'
                    : 'bg-rose-900 hover:bg-rose-950 cursor-pointer active:scale-98'
                }`}
              >
                {isSaving ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Saving…</span>
                  </>
                ) : (
                  <span>Save Plan</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reorder Success Toast */}
      {reorderToast && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 bg-stone-900 text-white px-5 py-3 rounded-xl shadow-xl text-xs font-semibold flex items-center gap-2 border border-stone-700"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{reorderToast}</span>
        </div>
      )}
    </div>
  );
};

export default AdminPlansPage;
