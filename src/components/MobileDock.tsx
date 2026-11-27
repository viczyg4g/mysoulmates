import React, { useEffect, useState } from 'react';
import { ArrowRight, MessageCircle } from 'lucide-react';
import { getWhatsAppSupportUrl } from '../config';

type MobileDockProps = {
  /** Element id to scroll to when the primary action is tapped. */
  targetId?: string;
  label?: string;
};

/**
 * App-style bottom dock for phones. Appears only once the hero CTAs have
 * scrolled away, so it never competes with them.
 */
export const MobileDock: React.FC<MobileDockProps> = ({
  targetId = 'get-started',
  label = 'Begin matchmaking',
}) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 460);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div
      className={`md:hidden mobile-dock transition-all duration-300 ${
        visible ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
      }`}
      aria-hidden={!visible}
    >
      <div className="mx-auto flex w-full max-w-md items-center gap-2">
        <a
          href={getWhatsAppSupportUrl()}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat with support on WhatsApp"
          className="tap-target shrink-0 bg-ivory border border-hairline text-trust"
        >
          <MessageCircle className="w-[1.15rem] h-[1.15rem]" />
        </a>

        <a
          href={`#${targetId}`}
          tabIndex={visible ? 0 : -1}
          className="btn-primary flex-1 !min-h-[46px]"
        >
          {label}
          <ArrowRight className="w-4 h-4" />
        </a>
      </div>
    </div>
  );
};
