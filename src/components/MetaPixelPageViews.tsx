import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { trackMetaPageView } from '../lib/metaPixel';

/**
 * Fires `fbq('track', 'PageView')` once per page and once per route change.
 *
 * Why this and not the call inside the base code: the base code in index.html
 * only initialises the pixel. Tracking there *and* here would count the first
 * page twice, so the router is the single source of PageView.
 *
 * `location.key` is unique to each history entry, so returning to a page you
 * already visited still counts (a real page view), while a re-render of the
 * same entry does not fire again.
 */
export const MetaPixelPageViews = () => {
  const location = useLocation();

  useEffect(() => {
    trackMetaPageView();
  }, [location.key]);

  return null;
};
