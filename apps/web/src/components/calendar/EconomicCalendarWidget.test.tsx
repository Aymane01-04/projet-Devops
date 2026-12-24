import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EconomicCalendarWidget, {
  MQL5_ATTRIBUTION_URL,
  MQL5_CALENDAR_SCRIPT_URL,
} from './EconomicCalendarWidget';

type WidgetConfig = {
  containerId: string;
  width?: string;
  height?: string;
  mode?: number;
  lang?: string;
  dateformat?: string;
  theme?: number;
  fw?: string;
};

function findInjectedScript() {
  return document.querySelector<HTMLScriptElement>('script[data-marketsense-mql5-calendar="true"]');
}

function removeInjectedScripts() {
  document.querySelectorAll('script').forEach((script) => {
    const src = script.getAttribute('src') ?? script.src;
    if (script.hasAttribute('data-marketsense-mql5-calendar') || src.includes('tradays.com/c/js/widgets/calendar/widget.js')) {
      script.remove();
    }
  });
}

function installEconomicCalendarStub(onCall?: (config: WidgetConfig) => void) {
  const stub = vi.fn((config: WidgetConfig) => {
    onCall?.(config);
    const target = document.getElementById(config.containerId);
    if (!target) return;
    const iframe = document.createElement('iframe');
    iframe.src = 'https://www.tradays.com/en/economic-calendar/widget';
    iframe.title = 'Economic Calendar';
    target.appendChild(iframe);
  });
  window.economicCalendar = stub;
  return stub;
}

describe('EconomicCalendarWidget', () => {
  beforeEach(() => {
    removeInjectedScripts();
    delete window.economicCalendar;
  });

  afterEach(() => {
    removeInjectedScripts();
    delete window.economicCalendar;
  });

  it('injects the official HTTPS script once and renders loading, ready, and attribution states', async () => {
    render(<EconomicCalendarWidget />);

    expect(screen.getByRole('status')).toHaveTextContent(/Loading MQL5 economic calendar/i);

    const script = findInjectedScript();
    expect(script).not.toBeNull();
    expect(script?.src).toBe(MQL5_CALENDAR_SCRIPT_URL);
    expect(script?.src.startsWith('https://')).toBe(true);

    const calendar = installEconomicCalendarStub();
    script!.dispatchEvent(new Event('load'));

    await waitFor(() => expect(calendar).toHaveBeenCalledTimes(1));
    const config = calendar.mock.calls[0][0] as WidgetConfig & Record<string, unknown>;
    expect(config).toMatchObject({
      width: '100%',
      height: '100%',
      mode: 2,
      lang: 'en',
      dateformat: 'DMY',
      theme: 1,
      fw: 'react',
    });
    expect(config.containerId).toMatch(/^marketsense-economic-calendar-\d+$/);
    expect(config).not.toHaveProperty('currency');
    expect(config).not.toHaveProperty('country');
    expect(config).not.toHaveProperty('impact');
    expect(config).not.toHaveProperty('category');

    const iframe = document.querySelector('iframe');
    expect(iframe).not.toBeNull();
    iframe!.dispatchEvent(new Event('load'));

    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

    const attribution = screen.getByRole('link', { name: 'MQL5 Algo Trading Community' });
    expect(attribution).toHaveAttribute('href', MQL5_ATTRIBUTION_URL);
    expect(attribution).toHaveAttribute('target', '_blank');
    expect(attribution.getAttribute('rel')).toContain('noopener');
  });

  it('does not inject a duplicate script after unmount and remount', async () => {
    const first = render(<EconomicCalendarWidget />);
    const script = findInjectedScript();
    expect(script).not.toBeNull();
    installEconomicCalendarStub();
    script!.dispatchEvent(new Event('load'));

    await waitFor(() => expect(document.querySelectorAll('iframe')).toHaveLength(1));
    expect(window.economicCalendar).toHaveBeenCalledTimes(1);

    first.unmount();
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    expect(findInjectedScript()).not.toBeNull();

    render(<EconomicCalendarWidget />);
    await waitFor(() => expect(window.economicCalendar).toHaveBeenCalledTimes(2));
    expect(document.querySelectorAll('iframe')).toHaveLength(1);

    const widgetScripts = Array.from(document.scripts).filter((script) => {
      const src = script.getAttribute('src') ?? script.src;
      return src.includes('tradays.com/c/js/widgets/calendar/widget.js');
    });
    expect(widgetScripts).toHaveLength(1);
  });

  it('shows an error fallback when the script fails and retries cleanly', async () => {
    const user = userEvent.setup();
    render(<EconomicCalendarWidget />);

    findInjectedScript()!.dispatchEvent(new Event('error'));

    expect(await screen.findByRole('alert')).toHaveTextContent(/MQL5 calendar unavailable/i);
    expect(screen.getByText(/Unable to load the official MQL5 calendar script/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'MQL5 Algo Trading Community' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: /Retry/i }));

    const retryScript = await waitFor(() => {
      const injected = findInjectedScript();
      expect(injected).not.toBeNull();
      return injected;
    });
    expect(document.querySelectorAll('script[data-marketsense-mql5-calendar="true"]')).toHaveLength(1);
    const calendar = installEconomicCalendarStub();
    retryScript!.dispatchEvent(new Event('load'));

    await waitFor(() => expect(calendar).toHaveBeenCalledTimes(1));
    document.querySelector('iframe')!.dispatchEvent(new Event('load'));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});
