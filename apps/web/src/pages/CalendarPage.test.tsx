import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import CalendarPage from './CalendarPage';

vi.mock('../components/calendar/EconomicCalendarWidget', () => ({
  default: () => <div data-testid="mql5-calendar-widget" />,
}));

describe('CalendarPage', () => {
  it('presents the Gold-focused calendar page with explicit widget limitations', () => {
    render(<CalendarPage />);

    expect(screen.getByRole('heading', { name: 'Gold Economic Calendar' })).toBeInTheDocument();
    expect(screen.getByText('Economic events relevant to XAUUSD.')).toBeInTheDocument();
    expect(screen.getByText(/Economic events can influence Gold but do not guarantee a market direction/i)).toBeInTheDocument();

    expect(screen.getByText('USD inflation')).toBeInTheDocument();
    expect(screen.getByText('CPI, Core CPI, PPI')).toBeInTheDocument();
    expect(screen.getByText('Federal Reserve')).toBeInTheDocument();
    expect(screen.getByText(/FOMC, interest rate decisions, Powell speeches/i)).toBeInTheDocument();
    expect(screen.getByText('US employment')).toBeInTheDocument();
    expect(screen.getByText(/NFP, unemployment rate, jobless claims/i)).toBeInTheDocument();
    expect(screen.getByText('US economic growth')).toBeInTheDocument();
    expect(screen.getByText(/GDP, Retail Sales, ISM, PMI/i)).toBeInTheDocument();

    expect(screen.getByText(/XAUUSD-only filtering is not available in the official widget/i)).toBeInTheDocument();
    expect(screen.getByText(/official general economic calendar, not a verified Gold-only feed/i)).toBeInTheDocument();
    expect(screen.getByText(/does not invent events, fabricate economic values/i)).toBeInTheDocument();
    expect(screen.getByTestId('mql5-calendar-widget')).toBeInTheDocument();
  });
});
