'use client';

// ShowCard + CardDeck — the showcase's card layout.
//
//   phone (< 768)   one card at a time in a horizontal, snap-scrolling deck you
//                   swipe through. The visual inside a card is a PREVIEW there:
//                   a see-through button covers it, so a swipe always moves
//                   the deck and a tap opens it full screen, where it is fully
//                   interactive.
//   iPad / desktop  a grid; visuals are interactive in place, and "Open" still
//                   gives the full-screen view.
//
// Every visual mounts when its card is near (LazyVisual) and then STAYS
// mounted (2026-10-05 polish: unmounting on scroll-away re-ran each layout
// and showed a blank box on the way back; the canvases pause themselves when
// off screen instead). "Near" is one card either side in the phone deck (the
// deck itself is the observer root, so a card waiting to the right counts) and
// ONE VIEWPORT of page ahead (round 4: 600 px let a fast scroll outrun it).
// Until a visual has drawn, the card shows a neutral shimmer skeleton
// (VisualLoading). Round 4: it used to print the pipeline's own words ("Tree:
// waiting to draw · Queued Read Draw"), which a recruiter scrolling fast read
// as debug output; what it is loading is now for screen readers only.
// In jsdom (no IntersectionObserver) everything mounts.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowsOut, ArrowSquareOut, X, CaretLeft, CaretRight } from '@phosphor-icons/react';
import s from './deck.module.css';

export type CardMode = 'card' | 'full';

/** The phone deck's scroller, so a card's visual can count as near while it
 *  waits one swipe away (an IntersectionObserver on the viewport cannot see
 *  past the deck's own clip). */
const DeckRoot = createContext<RefObject<HTMLDivElement | null> | null>(null);

const PHONE_MQ = '(max-width: 767px)';

/** True once the element has been near; it stays true (mount once). */
function useOnceNear(ref: { current: HTMLElement | null }): boolean {
  const deck = useContext(DeckRoot);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const phone = typeof window !== 'undefined' && !!window.matchMedia?.(PHONE_MQ).matches;
    const root = phone ? deck?.current ?? null : null;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setNear(true); },
      root ? { root, rootMargin: '0px 100% 0px 100%' } : { rootMargin: '100% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, deck, near]);
  return near;
}

/** True while a media query matches (false on the server and the first
 *  client frame, so nothing that depends on it is in the server HTML). */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const read = () => setOn(mq.matches);
    read();
    mq.addEventListener?.('change', read);
    return () => mq.removeEventListener?.('change', read);
  }, [query]);
  return on;
}

/** True on a phone-width viewport (the deck, where card visuals are previews). */
export function useIsPhone(): boolean {
  return useMedia(PHONE_MQ);
}

/** A phone held upright: a touch screen, portrait, phone width. The only
 *  device that "Turn the phone sideways" is true of (round 5: desktop and
 *  iPad cards said it). */
export const PORTRAIT_PHONE_MQ = '(pointer: coarse) and (orientation: portrait) and (max-width: 767px)';

/** A visual that has not drawn yet: a neutral shimmer skeleton. `what` is
 *  announced to screen readers only; `steps` and `at` are kept for callers
 *  but never drawn (round 4: no pipeline words on a recruiter screen). */
export function VisualLoading({ what }: {
  what: string;
  steps?: string[];
  at?: number;
}) {
  return (
    <div className={s.loading} data-visual-loading role="status" aria-live="polite" aria-busy="true">
      <div className={s.shimmer} aria-hidden>
        <span /><span /><span /><span /><span /><span />
      </div>
      <span className={s.srOnly}>{what}</span>
    </div>
  );
}

/** Mounts its children once near the viewport and keeps them mounted. Keeps
 *  the box size, so nothing jumps when a visual mounts. */
export function LazyVisual({ children, label, off, onOpen }: {
  children: () => ReactNode;
  label: string;
  off?: boolean;
  /** Phone only: a see-through button over the preview that opens it. */
  onOpen?: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const near = useOnceNear(ref) && !off;
  return (
    <div ref={ref} className={s.visual} data-mounted={near || undefined}>
      {near ? children() : <VisualLoading what={off ? `${label} is open full screen` : `Loading ${label}`} />}
      {onOpen && <button type="button" className={s.tapOpen} onClick={onOpen} aria-label={`Open ${label}`} />}
    </div>
  );
}

export function ShowCard({
  id,
  title,
  meta,
  wide,
  tall,
  note,
  children,
  testid,
  plain,
  href,
  fit,
  action,
}: {
  id: string;
  title: string;
  meta?: ReactNode;
  /** Spans two grid columns from iPad up. */
  wide?: boolean;
  tall?: boolean;
  note?: ReactNode;
  /** Renders the visual; called with where it is being drawn. */
  children: (mode: CardMode) => ReactNode;
  testid?: string;
  /** Not a visual: render the content as-is (no fixed box, no full screen). */
  plain?: boolean;
  /** The full v6 page this card comes from. */
  href?: string;
  /** From iPad up, the visual takes its natural height (the org chart reflows
   *  instead of zooming, so it must not be clipped to a fixed box). */
  fit?: boolean;
  /** A labelled button in the header (the tree's "See the entire org");
   *  handed the card's own open-full-screen. */
  action?: (openFull: () => void) => ReactNode;
}) {
  const [full, setFull] = useState(false);
  const close = useCallback(() => setFull(false), []);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [full, close]);

  return (
    <article
      className={s.card}
      data-wide={wide || undefined}
      data-tall={tall || undefined}
      data-fit={fit || undefined}
      id={`show-${id}`}
      data-testid={testid ?? `show-card-${id}`}
      aria-labelledby={`show-${id}-title`}
    >
      <header className={s.cardHead}>
        <div className={s.cardTitles}>
          <h3 className={s.cardTitle} id={`show-${id}-title`}>{title}</h3>
          {meta && <span className={s.cardMeta}>{meta}</span>}
        </div>
        {action?.(() => setFull(true))}
        {href && (
          <a className={s.open} href={href} aria-label={`Open the full ${title} page`}>
            <ArrowSquareOut size={18} aria-hidden />
          </a>
        )}
        {!plain && (
          <button type="button" className={s.open} onClick={() => setFull(true)} aria-label={`Open ${title} full screen`}>
            <ArrowsOut size={18} aria-hidden />
          </button>
        )}
      </header>
      {plain ? <div className={s.plain}>{children('card')}</div> : <LazyVisual label={title} off={full} onOpen={() => setFull(true)}>{() => children('card')}</LazyVisual>}
      {note && <p className={s.note}>{note}</p>}
      {full && (
        <div className={s.full} role="dialog" aria-modal="true" aria-label={title} data-testid={`show-full-${id}`}>
          <div className={s.fullHead}>
            <h3 className={s.cardTitle}>{title}</h3>
            {meta && <span className={s.cardMeta}>{meta}</span>}
            <button type="button" className={s.close} onClick={close} aria-label="Close">
              <X size={20} aria-hidden />
            </button>
          </div>
          <div className={s.fullBody}>{children('full')}</div>
        </div>
      )}
    </article>
  );
}

/** The deck: swipe on a phone, grid above. Pager buttons for the phone deck
 *  so it is reachable without a swipe (and by keyboard). */
export function CardDeck({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const step = useCallback((dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: 'smooth' });
  }, []);
  return (
    <section className={s.deckWrap} aria-label={label}>
      <div className={s.pager}>
        <button type="button" className={s.pageBtn} onClick={() => step(-1)} aria-label="Previous card">
          <CaretLeft size={18} aria-hidden />
        </button>
        <span className={s.pagerHint}>Swipe for more</span>
        <button type="button" className={s.pageBtn} onClick={() => step(1)} aria-label="Next card">
          <CaretRight size={18} aria-hidden />
        </button>
      </div>
      <div className={s.deck} ref={ref} data-testid="show-deck">
        <DeckRoot.Provider value={ref}>{children}</DeckRoot.Provider>
      </div>
    </section>
  );
}
