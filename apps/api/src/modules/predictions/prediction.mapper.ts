import type {
  MarketPredictionRecord,
  SavedMarketPrediction,
} from './types/market-prediction.types';
import type {
  PredictionEvidence,
  PublicMarketPrediction,
} from './types/market-prediction-api.types';

export function toPublicMarketPrediction(
  record: MarketPredictionRecord | SavedMarketPrediction,
): PublicMarketPrediction {
  const {
    config: _config,
    idempotencyKey: _idempotencyKey,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    outcome: _outcome,
    ...safe
  } = record as SavedMarketPrediction;
  return safe;
}

export function toPredictionEvidence(record: MarketPredictionRecord): PredictionEvidence {
  return {
    predictionId: record.id,
    engineVersion: record.engineVersion,
    session: record.session,
    status: record.status,
    direction: record.direction,
    referenceDate: record.referenceDate,
    dataCutoffAt: record.dataCutoffAt,
    windowStart: record.windowStart,
    windowEnd: record.windowEnd,
    evidenceCount: record.evidenceCount,
    metrics: record.metrics,
    confidence: record.confidence,
    probabilities: record.probabilities,
    factors: record.factors,
    explanation: record.explanation,
    insufficientReasons: record.insufficientReasons,
    generatedAt: record.generatedAt,
  };
}
