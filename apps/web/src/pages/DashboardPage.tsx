import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CalendarDays,
  FileText,
  Globe2,
  Newspaper,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AuthUser } from '../authTypes';
import { fetchNews, fetchNewsStats, type NewsArticle, type NewsCategory, type NewsStats } from '../api/news';
import { fetchXauUsdPrice, type XauUsdPriceQuote } from '../api/marketPrice';
import { fetchLatestPredictions, type PublicMarketPrediction } from '../api/predictions';
import { readAccessToken } from '../api/session';
import EconomicCalendarWidget from '../components/calendar/EconomicCalendarWidget';
import DataStatusBanner from '../components/dashboard/DataStatusBanner';
import GoldPriceCard from '../components/dashboard/GoldPriceCard';
import MetricCard from '../components/dashboard/MetricCard';
import SessionPredictionCard from '../components/dashboard/SessionPredictionCard';
import { DataStatusBadge, TrendBadge, type DataStatus, type Trend } from '../components/dashboard/Badges';
import NewsFeedItem from '../components/news/NewsFeedItem';
import PanelState from '../components/dashboard/PanelState';
import { NEWS_CATEGORY_OPTIONS } from '../constants/news';
import { PREDICTION_SESSION_HOURS, PREDICTION_SESSION_LABELS, PREDICTION_SESSION_ORDER } from '../constants/predictions';
import { formatLongDate, formatUtcDateTime } from '../lib/format';

const SENTIMENT_LABELS: Record<Trend, string> = {
  BULLISH: 'Bullish',
  BEARISH: 'Bearish',
  NEUTRAL: 'Neutral',
};

const GOLD_PRICE_REFRESH_MS = 30_000;

export default function DashboardPage({ user }: { user: AuthUser }) {
  const [newsCategory, setNewsCategory] = useState<NewsCategory | 'ALL'>('ALL');
  const [newsArticles, setNewsArticles] = useState<NewsArticle[]>([]);
  const [newsStats, setNewsStats] = useState<NewsStats | null>(null);
  const [newsStatsError, setNewsStatsError] = useState<string | null>(null);
  const [newsStatsLoading, setNewsStatsLoading] = useState(true);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsError, setNewsError] = useState<string | null>(null);
  const [newsRefreshKey, setNewsRefreshKey] = useState(0);
  const [goldQuote, setGoldQuote] = useState<XauUsdPriceQuote | null>(null);
  const [goldLoading, setGoldLoading] = useState(true);
  const [goldRefreshing, setGoldRefreshing] = useState(false);
  const [goldError, setGoldError] = useState<string | null>(null);
  const [goldRefreshKey, setGoldRefreshKey] = useState(0);
  const [predictions, setPredictions] = useState<PublicMarketPrediction[]>([]);
  const [predictionsLoading, setPredictionsLoading] = useState(true);
  const [predictionsError, setPredictionsError] = useState<string | null>(null);
  const [predictionsRefreshKey, setPredictionsRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setNewsLoading(true);
    setNewsError(null);
    fetchNews(
      {
        page: 1,
        pageSize: 5,
        category: newsCategory === 'ALL' ? undefined : newsCategory,
        sort: 'published_desc',
      },
      controller.signal,
    )
      .then((result) => setNewsArticles(result.data))
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setNewsError(reason.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setNewsLoading(false);
      });
    return () => controller.abort();
  }, [newsCategory, newsRefreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    setNewsStatsLoading(true);
    setNewsStatsError(null);
    fetchNewsStats(controller.signal)
      .then((stats) => {
        if (!controller.signal.aborted) setNewsStats(stats);
      })
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setNewsStatsError(reason.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setNewsStatsLoading(false);
      });
    return () => controller.abort();
  }, [newsRefreshKey]);

  useEffect(() => {
    let cancelled = false;
    let activeController: AbortController | null = null;

    const loadGoldPrice = (initial: boolean) => {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      if (initial) setGoldLoading(true);
      else setGoldRefreshing(true);

      fetchXauUsdPrice(controller.signal)
        .then((quote) => {
          if (cancelled) return;
          setGoldQuote(quote);
          setGoldError(null);
        })
        .catch((reason: Error) => {
          if (cancelled || controller.signal.aborted) return;
          setGoldError(reason.message);
        })
        .finally(() => {
          if (cancelled || controller.signal.aborted) return;
          setGoldLoading(false);
          setGoldRefreshing(false);
        });
    };

    loadGoldPrice(true);
    const intervalId = window.setInterval(() => loadGoldPrice(false), GOLD_PRICE_REFRESH_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      activeController?.abort();
    };
  }, [goldRefreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    const token = readAccessToken();
    if (!token) {
      setPredictionsError('Votre session a expiré. Reconnectez-vous.');
      setPredictions([]);
      setPredictionsLoading(false);
      return () => controller.abort();
    }
    setPredictionsLoading(true);
    setPredictionsError(null);
    fetchLatestPredictions(token, controller.signal)
      .then((result) => setPredictions(result.data))
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setPredictionsError(reason.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPredictionsLoading(false);
      });
    return () => controller.abort();
  }, [predictionsRefreshKey]);

  const firstname = user.fullName.split(' ').filter(Boolean)[0] ?? user.fullName;
  const positive = newsStats?.bySentiment?.POSITIVE ?? 0;
  const neutral = newsStats?.bySentiment?.NEUTRAL ?? 0;
  const negative = newsStats?.bySentiment?.NEGATIVE ?? 0;
  const analyzedCount = positive + neutral + negative;
  const hasSentiment = analyzedCount > 0;
  const positivePct = hasSentiment ? Math.round((positive / analyzedCount) * 100) : 0;
  const negativePct = hasSentiment ? Math.round((negative / analyzedCount) * 100) : 0;
  const neutralPct = hasSentiment ? Math.max(0, 100 - positivePct - negativePct) : 0;
  const sentimentTrend: Trend = hasSentiment && positive > negative
    ? 'BULLISH'
    : hasSentiment && negative > positive
      ? 'BEARISH'
      : 'NEUTRAL';
  const newsStatsStatus: DataStatus = newsStatsError ? 'ERROR' : newsStats ? 'REAL' : 'NOT_CONFIGURED';
  const predictionBySession = new Map(predictions.map((item) => [item.session, item]));
  const latestPredictionGeneratedAt = predictions.reduce<string | null>((latest, prediction) => {
    const generatedAt = prediction.generatedAt;
    if (!generatedAt) return latest;
    if (!latest || Date.parse(generatedAt) > Date.parse(latest)) return generatedAt;
    return latest;
  }, null);
  const predictionsStatus: DataStatus = predictionsError ? 'ERROR' : predictions.length > 0 ? 'REAL' : 'NOT_CONFIGURED';
  const predictionsModelStatus: DataStatus = predictionsError ? 'ERROR' : predictions.length > 0 ? 'REAL' : 'NOT_CONFIGURED';

  return (
    <>
      <section className="welcome dash-header">
        <div>
          <div className="eyebrow"><span /> {formatLongDate(new Date()).toUpperCase()} · XAUUSD</div>
          <h1>Bonjour, {firstname} <span aria-hidden="true">👋</span></h1>
          <p>Voici le point fondamental sur l’or aujourd’hui.</p>
        </div>
        <div className="dash-header-actions">
          <span className="calendar-provider-badge">
            <ShieldCheck size={13} aria-hidden="true" />
            Données réelles
          </span>
        </div>
      </section>

      <DataStatusBanner status={predictionsStatus} modelStatus={predictionsModelStatus} lastGeneratedAt={latestPredictionGeneratedAt} />

      <section className="metric-grid">
        <GoldPriceCard
          quote={goldQuote}
          loading={goldLoading}
          refreshing={goldRefreshing}
          error={goldError}
          onRefresh={() => setGoldRefreshKey((key) => key + 1)}
        />

        <MetricCard
          label="Sentiment des actualités"
          icon={Activity}
          tone="green"
          footer={
            <>
              <span>
                {analyzedCount > 0
                  ? `${analyzedCount} actualité${analyzedCount > 1 ? 's' : ''} analysée${analyzedCount > 1 ? 's' : ''}`
                  : newsStats
                    ? `${newsStats.total} actualité${newsStats.total > 1 ? 's' : ''} · sentiment non classé`
                    : 'Flux externe'}
              </span>
              <DataStatusBadge status={newsStatsStatus} />
            </>
          }
        >
          {hasSentiment ? (
            <>
              <div className="metric-value dash-metric-value">
                {SENTIMENT_LABELS[sentimentTrend]}
                <TrendBadge trend={sentimentTrend} />
              </div>
              <div className="dash-sentiment-track" aria-hidden="true">
                <i className="dash-sentiment-positive" style={{ width: `${positivePct}%` }} />
                <i className="dash-sentiment-neutral" style={{ width: `${neutralPct}%` }} />
                <i className="dash-sentiment-negative" style={{ width: `${negativePct}%` }} />
              </div>
              <div className="dash-sentiment-legend">
                <span className="green-text">{positivePct}% positif</span>
                <span>{neutralPct}% neutre</span>
                <span className="red-text">{negativePct}% négatif</span>
              </div>
            </>
          ) : (
            <div className="dash-metric-line">
              {newsStatsLoading
                ? 'Chargement des analyses de sentiment…'
                : 'Aucune actualité classée par sentiment pour l’instant.'}
            </div>
          )}
        </MetricCard>

        <MetricCard
          label="Actualités disponibles"
          icon={Newspaper}
          tone="blue"
          footer={
            <>
              <span>
                {newsStats
                  ? `${newsStats.byProvider?.marketaux ?? 0} Marketaux · ${newsStats.byProvider?.finnhub ?? 0} Finnhub`
                  : 'Flux externe'}
              </span>
              <DataStatusBadge status={newsStatsStatus} />
            </>
          }
        >
          <div className="metric-value dash-metric-value">
            {newsStats ? newsStats.total : '—'}
            <span className="metric-change">Flux externe</span>
          </div>
          <div className="dash-metric-line">
            Dernière publication : {newsStats?.latestPublishedAt ? formatUtcDateTime(newsStats.latestPublishedAt) : '—'}
          </div>
        </MetricCard>

        <MetricCard
          label="Statut des prédictions"
          icon={Zap}
          tone="purple"
          footer={<><ShieldCheck size={13} /> Données issues de l'API prédictions</>}
        >
          <div className="metric-value dash-metric-value dash-model-value">
            <DataStatusBadge status={predictionsModelStatus} />
          </div>
          <div className="dash-model-lines">
            <span>Sessions : <b>{predictions.length} / {PREDICTION_SESSION_ORDER.length}</b></span>
            <span>Source : <b>{predictionsError ? 'Erreur' : predictionsLoading ? 'Chargement' : 'Backend'}</b></span>
          </div>
        </MetricCard>
      </section>

      <section className="panel prediction-panel">
        <div className="section-head">
          <div>
            <div className="eyebrow small-eyebrow">ANALYSE FONDAMENTALE</div>
            <h2>Perspectives par session</h2>
            <p>Trois analyses indépendantes, fondées sur les informations disponibles.</p>
          </div>
          <div className="dash-header-actions">
            {predictionsError ? (
              <button type="button" className="text-button" onClick={() => setPredictionsRefreshKey((key) => key + 1)}>
                <RefreshCw size={13} /> Réessayer
              </button>
            ) : null}
            <Link className="text-button" to="/predictions">Voir toutes les prédictions <ArrowRight size={15} /></Link>
          </div>
        </div>
        <div className="session-grid">
          {PREDICTION_SESSION_ORDER.map((session) => (
            <SessionPredictionCard
              key={session}
              session={session}
              label={PREDICTION_SESSION_LABELS[session]}
              hoursUtc={PREDICTION_SESSION_HOURS[session]}
              prediction={predictionBySession.get(session) ?? null}
              loading={predictionsLoading}
              error={predictionsError}
            />
          ))}
        </div>
        <div className="explain-note">
          <Sparkles size={15} />
          <span>
            {predictionsError
              ? "Les prédictions n'ont pas pu être chargées depuis l'API."
              : predictionsLoading
                ? 'Chargement des prédictions réelles.'
                : predictions.length > 0
                  ? 'Prédictions réelles issues du moteur fondamental.'
                  : "Aucune prédiction réelle disponible pour l'instant."}
          </span>
          <DataStatusBadge status={predictionsStatus} />
        </div>
      </section>

      <div className="lower-grid">
        <section className="panel news-panel">
          <div className="section-head compact">
            <div>
              <div className="eyebrow small-eyebrow">VEILLE FONDAMENTALE</div>
              <h2>Actualités à impact sur l’or</h2>
            </div>
            <Link className="text-button" to="/news">Toutes les actualités <ArrowRight size={15} /></Link>
          </div>

          <div className="dash-news-filter" role="group" aria-label="Filtrer les actualités par catégorie">
            {NEWS_CATEGORY_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={newsCategory === option.value ? 'active' : ''}
                aria-pressed={newsCategory === option.value}
                onClick={() => setNewsCategory(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div aria-busy={newsLoading}>
            {newsLoading ? (
              <PanelState variant="loading" title="Chargement des actualités…" message="Récupération du flux externe." />
            ) : newsError ? (
              <div className="newspage-error">
                <PanelState variant="error" title="Flux d’actualités indisponible" message={newsError} />
                <button type="button" className="newspage-retry" onClick={() => setNewsRefreshKey((key) => key + 1)}>
                  <RefreshCw size={13} /> Réessayer
                </button>
              </div>
            ) : newsArticles.length === 0 ? (
              <PanelState
                variant="empty"
                icon={Newspaper}
                title="Aucune actualité"
                message={newsCategory === 'ALL' ? 'Aucun article n’a encore été collecté.' : 'Aucune actualité ne correspond à cette catégorie.'}
              />
            ) : (
              <div className="news-list">
                {newsArticles.map((article) => <NewsFeedItem key={article.id} article={article} compact />)}
              </div>
            )}
          </div>
        </section>

        <section className="panel calendar-panel dash-calendar-panel">
          <div className="section-head compact">
            <div>
              <div className="eyebrow small-eyebrow">AGENDA MACROÉCONOMIQUE</div>
              <h2>Agenda macroéconomique</h2>
              <p>Widget officiel MQL5 / Tradays.</p>
            </div>
            <Link className="icon-button subtle" to="/calendar" aria-label="Ouvrir le calendrier"><ArrowRight size={16} /></Link>
          </div>

          <div className="calendar-limitation dash-calendar-limitation" role="note">
            <ShieldAlert size={16} aria-hidden="true" />
            <div>
              <b>Filtrage XAUUSD non disponible dans le widget officiel</b>
              <p>
                Ce flux est le calendrier économique général. Utilisez le filtre du widget pour afficher les
                événements USD et les niveaux d’impact souhaités.
              </p>
            </div>
          </div>

          <EconomicCalendarWidget className="dash-calendar-widget" />

          <p className="calendar-context-note">
            MarketSense AI affiche le flux fournisseur tel quel et ne génère aucun événement ni valeur économique.
          </p>
        </section>
      </div>

      <footer>
        <span><Globe2 size={14} /> Données horodatées en UTC</span>
        <span>MarketSense AI <i /> Plateforme d’aide à la décision</span>
        <Link to="/system-health"><FileText size={13} /> État des services</Link>
      </footer>
    </>
  );
}
