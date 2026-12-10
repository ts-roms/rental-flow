export interface HealthCheckResult {
  status: 'up' | 'down';
  latencyMs?: number;
}

export interface LivenessReport {
  status: 'ok';
  uptimeSeconds: number;
}

export interface ReadinessReport {
  status: 'ok';
  checks: Record<string, HealthCheckResult>;
}
