import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, Loader2, RefreshCw } from 'lucide-react';

export const MQL5_CALENDAR_SCRIPT_URL = 'https://www.tradays.com/c/js/widgets/calendar/widget.js?v=16';
export const MQL5_ATTRIBUTION_URL =
  'https://www.mql5.com/?utm_source=calendar.widget&utm_medium=link&utm_term=economic.calendar&utm_content=visit.mql5.calendar&utm_campaign=202.calendar.widget';
const MQL5_CALENDAR_FALLBACK_URL =
  'https://www.mql5.com/en/economic-calendar?utm_source=calendar.widget&utm_medium=link&utm_term=economic.calendar&utm_content=visit.mql5.calendar&utm_campaign=202.calendar.widget';
const SCRIPT_MARKER = 'data-marketsense-mql5-calendar';
const INJECTION_CHECK_MS = 1000;
const LOAD_TIMEOUT_MS = 15000;

export type EconomicCalendarWidgetProps = {
  mode?: 1 | 2;
  lang?: string;
  dateFormat?: 'DMY' | 'MDY' | 'YMD';
  theme?: 0 | 1;
  className?: string;
};

type CalendarStatus = 'loading' | 'ready' | 'error';

type Mql5CalendarConfig = {
  width: string;
  height: string;
  mode: number;
  lang: string;
  dateformat: string;
  theme: number;
  fw: string;
  containerId: string;
};

declare global {
  interface Window {
    economicCalendar?: (config: Mql5CalendarConfig) => void;
  }
}

let loaderPromise: Promise<void> | null = null;
let containerSequence = 0;

function hasEconomicCalendar() {
  return typeof window !== 'undefined' && typeof window.economicCalendar === 'function';
}

function findWidgetScript() {
  return Array.from(document.scripts).find((script) => {
    const src = script.getAttribute('src') ?? script.src;
    return src === MQL5_CALENDAR_SCRIPT_URL || src.includes('tradays.com/c/js/widgets/calendar/widget.js');
  });
}

function loadWidgetScript(): Promise<void> {
  if (hasEconomicCalendar()) return Promise.resolve();
  if (loaderPromise) return loaderPromise;

  const existing = findWidgetScript();
  const script = existing ?? document.createElement('script');
  if (!existing) {
    script.src = MQL5_CALENDAR_SCRIPT_URL;
    script.async = true;
    script.type = 'text/javascript';
    script.setAttribute(SCRIPT_MARKER, 'true');
  }

  const promise = new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      script.removeEventListener('load', handleLoad);
      script.removeEventListener('error', handleError);
    };

    function handleLoad() {
      cleanup();
      if (typeof window.economicCalendar === 'function') {
        resolve();
        return;
      }
      script.remove();
      reject(new Error('The official MQL5 calendar script loaded without exposing its API.'));
    }

    function handleError() {
      cleanup();
      script.remove();
      reject(new Error('Unable to load the official MQL5 calendar script.'));
    }

    script.addEventListener('load', handleLoad);
    script.addEventListener('error', handleError);
    if (!existing) document.head.appendChild(script);
  });

  loaderPromise = promise;
  const finalize = () => {
    if (loaderPromise === promise) loaderPromise = null;
  };
  promise.then(finalize, finalize);
  return promise;
}

export default function EconomicCalendarWidget({
  mode = 2,
  lang = 'en',
  dateFormat = 'DMY',
  theme = 1,
  className,
}: EconomicCalendarWidgetProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<CalendarStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    let cancelled = false;
    let frame: HTMLIFrameElement | null = null;
    let frameLoadHandler: (() => void) | null = null;
    let frameLoaded = false;
    let injectionTimer: number | undefined;
    let loadTimer: number | undefined;

    const target = document.createElement('div');
    target.id = `marketsense-economic-calendar-${++containerSequence}`;
    target.className = 'calendar-widget-target';
    host.replaceChildren(target);

    const showError = (message: string) => {
      if (cancelled) return;
      setStatus('error');
      setErrorMessage(message);
    };

    setStatus('loading');
    setErrorMessage(null);

    loadWidgetScript()
      .then(() => {
        if (cancelled) return;
        if (typeof window.economicCalendar !== 'function') {
          showError('The official MQL5 calendar API is unavailable.');
          return;
        }

        window.economicCalendar({
          width: '100%',
          height: '100%',
          mode,
          lang,
          dateformat: dateFormat,
          theme,
          fw: 'react',
          containerId: target.id,
        });

        const iframe = target.querySelector('iframe');
        if (!iframe) {
          injectionTimer = window.setTimeout(() => {
            if (!cancelled && !target.querySelector('iframe')) {
              showError('The official MQL5 widget did not create its iframe.');
            }
          }, INJECTION_CHECK_MS);
          return;
        }

        frame = iframe;
        frameLoadHandler = () => {
          frameLoaded = true;
          if (cancelled) return;
          setStatus('ready');
          setErrorMessage(null);
        };
        frame.addEventListener('load', frameLoadHandler);
        loadTimer = window.setTimeout(() => {
          if (!cancelled && !frameLoaded) {
            showError('The MQL5 calendar is taking longer than expected to respond.');
          }
        }, LOAD_TIMEOUT_MS);
      })
      .catch((reason: unknown) => {
        showError(reason instanceof Error ? reason.message : 'Unable to load the official MQL5 calendar.');
      });

    return () => {
      cancelled = true;
      if (injectionTimer !== undefined) window.clearTimeout(injectionTimer);
      if (loadTimer !== undefined) window.clearTimeout(loadTimer);
      if (frame && frameLoadHandler) frame.removeEventListener('load', frameLoadHandler);
      target.remove();
    };
  }, [mode, lang, dateFormat, theme, attempt]);

  const isLoading = status === 'loading';

  return (
    <div className={`calendar-widget ${className ?? ''}`.trim()}>
      <div className="calendar-widget-frame">
        <div ref={mountRef} className="calendar-widget-mount" aria-busy={isLoading} />
        {isLoading ? (
          <div className="calendar-widget-state calendar-widget-state--loading" role="status" aria-live="polite">
            <Loader2 className="spin" size={20} aria-hidden="true" />
            <b>Loading MQL5 economic calendar…</b>
            <span>Connecting to the official MQL5 / Tradays widget.</span>
          </div>
        ) : null}
        {status === 'error' ? (
          <div className="calendar-widget-state calendar-widget-state--error" role="alert">
            <AlertTriangle size={20} aria-hidden="true" />
            <b>MQL5 calendar unavailable</b>
            <span>{errorMessage ?? 'Unable to load the official MQL5 calendar.'}</span>
            <div className="calendar-widget-state-actions">
              <button
                type="button"
                className="calendar-widget-retry"
                onClick={() => setAttempt((value) => value + 1)}
              >
                <RefreshCw size={12} aria-hidden="true" />
                Retry
              </button>
              <a
                href={MQL5_CALENDAR_FALLBACK_URL}
                target="_blank"
                rel="noopener nofollow"
                className="calendar-widget-external"
              >
                Open MQL5 calendar
                <ExternalLink size={11} aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : null}
      </div>
      <div className="calendar-widget-attribution">
        <span>Economic calendar provider:</span>
        <a href={MQL5_ATTRIBUTION_URL} target="_blank" rel="noopener nofollow">
          MQL5 Algo Trading Community
        </a>
        <span>· Official Tradays widget</span>
      </div>
    </div>
  );
}
