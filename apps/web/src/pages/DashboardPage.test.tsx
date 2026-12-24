import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DashboardPage from './DashboardPage';
import type { AuthUser } from '../authTypes';

const apiMocks = vi.hoisted(() => ({
  fetchNews: vi.fn(),
  fetchNewsStats: vi.fn(),
  fetchLatestPredictions: vi.fn(),
  fetchXauUsdPrice: vi.fn(),
  readAccessToken: vi.fn(),
}));

vi.mock('../api/news', () => ({
  fetchNews: apiMocks.fetchNews,
  fetchNewsStats: apiMocks.fetchNewsStats,
}));
vi.mock('../api/marketPrice', () => ({ fetchXauUsdPrice: apiMocks.fetchXauUsdPrice }));
vi.mock('../api/predictions', () => ({ fetchLatestPredictions: apiMocks.fetchLatestPredictions }));
vi.mock('../api/session', () => ({ readAccessToken: apiMocks.readAccessToken }));
vi.mock('../components/calendar/EconomicCalendarWidget', () => ({
  default: ({ className }: { className?: string }) => <div data-testid="mql5-calendar-widget" className={className} />,
}));

const user: AuthUser = {
  id: 'u-trader',
  email: 'trader@example.com',
  fullName: 'Trader User',
  role: 'TRADER',
  createdAt: '2026-01-01T00:00:00.000Z',
  isActive: true,
};

const prediction = {
  id: 'pred-asian',
  session: 'ASIAN',
  direction: 'BULLISH',
  status: 'GENERATED',
  referenceDate: '2026-12-15T00:00:00.000Z',
  dataCutoffAt: '2026-12-15T00:00:00.000Z',
  windowStart: '2026-12-15T00:00:00.000Z',
  windowEnd: '2026-12-15T09:00:00.000Z',
  evidenceCount: 4,
  metrics: {
    bullishWeight: 1,
    bearishWeight: 0.2,
    neutralWeight: 0.1,
    totalWeight: 1.3,
    netScore: 0.8,
    normalizedScore: 0.6,
    agreement: 0.7,
    freshness: 0.8,
    diversity: 0.6,
  },
  confidence: 70,
  probabilities: { bullish: 60, bearish: 20, neutral: 20 },
  factors: [
    {
      analysisId: 'a1',
      newsArticleId: 'n1',
      category: 'FED',
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
      confidence: 80,
      weight: 0.72,
      contribution: 0.72,
      publishedAt: '2026-12-15T00:30:00.000Z',
      sourceName: 'Reuters',
    },
  ],
  explanation: 'Test prediction',
  insufficientReasons: [],
  engineVersion: 'test-v1',
  generatedAt: '2026-12-15T01:00:00.000Z',
};

const goldQuote = {
  symbol: 'XAUUSD',
  price: 3598.42,
  currency: 'USD',
  unit: 'troy_ounce',
  quoteTime: '2026-12-23T17:14:09.000Z',
  fetchedAt: '2026-12-23T17:14:10.000Z',
  stale: false,
  source: { name: 'XAUS.com', url: 'https://xaus.com/' },
};

const newsStats = {
  total: 10,
  byCategory: {},
  bySentiment: { POSITIVE: 6, NEGATIVE: 2, NEUTRAL: 2, UNKNOWN: 0 },
  byGoldImpact: {},
  byImpactLevel: {},
  latestPublishedAt: '2026-12-23T16:00:00.000Z',
  byProvider: { marketaux: 7, finnhub: 3 },
};

describe('DashboardPage real data', () => {
  beforeEach(() => {
    apiMocks.readAccessToken.mockReset().mockReturnValue('header.payload.signature');
    apiMocks.fetchNews.mockReset().mockResolvedValue({ data: [], pagination: { total: 0 } });
    apiMocks.fetchNewsStats.mockReset().mockResolvedValue(newsStats);
    apiMocks.fetchXauUsdPrice.mockReset().mockResolvedValue(goldQuote);
    apiMocks.fetchLatestPredictions.mockReset().mockResolvedValue({ generatedAt: '2026-12-15T01:00:00.000Z', data: [prediction] });
  });

  it('fetches latest predictions with the authenticated session token and renders live market data', async () => {
    render(<MemoryRouter><DashboardPage user={user} /></MemoryRouter>);

    await waitFor(() => expect(apiMocks.fetchLatestPredictions).toHaveBeenCalledWith('header.payload.signature', expect.any(AbortSignal)));
    expect(await screen.findByText('Test prediction')).toBeInTheDocument();
    expect(screen.getByText('Fed · Reuters · Haussier')).toBeInTheDocument();

    expect(await screen.findByText('USD/oz')).toBeInTheDocument();
    expect(screen.getByText('Temps réel')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Source : XAUS.com' })).toHaveAttribute('href', 'https://xaus.com/');
    expect(apiMocks.fetchXauUsdPrice).toHaveBeenCalledWith(expect.any(AbortSignal));

    expect(screen.getByText('60% positif')).toBeInTheDocument();
    expect(screen.getByText('20% négatif')).toBeInTheDocument();
    expect(screen.getByText('7 Marketaux · 3 Finnhub')).toBeInTheDocument();
  });

  it('embeds the official MQL5 calendar widget instead of demo calendar events', async () => {
    render(<MemoryRouter><DashboardPage user={user} /></MemoryRouter>);

    expect(await screen.findByTestId('mql5-calendar-widget')).toHaveClass('dash-calendar-widget');
    expect(screen.getByText(/Filtrage XAUUSD non disponible dans le widget officiel/i)).toBeInTheDocument();
    expect(screen.queryByText('Indice des prix PCE')).not.toBeInTheDocument();
    expect(screen.queryByText(/Mode démonstration/i)).not.toBeInTheDocument();
  });

  it('does not fetch latest predictions without a token', async () => {
    apiMocks.readAccessToken.mockReturnValue(null);
    render(<MemoryRouter><DashboardPage user={user} /></MemoryRouter>);

    await waitFor(() => expect(screen.getAllByText(/expir\u00e9/).length).toBeGreaterThan(0));
    expect(apiMocks.fetchLatestPredictions).not.toHaveBeenCalled();
  });

  it('keeps the live price card in an explicit error state when the backend is unavailable', async () => {
    apiMocks.fetchXauUsdPrice.mockRejectedValue(new Error('Le prix spot XAUUSD est temporairement indisponible.'));
    render(<MemoryRouter><DashboardPage user={user} /></MemoryRouter>);

    expect(await screen.findByText('Indisponible')).toBeInTheDocument();
    expect(screen.getAllByText(/temporairement indisponible/i).length).toBeGreaterThan(0);
  });
});
