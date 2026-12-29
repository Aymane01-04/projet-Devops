import { Controller, Get, Header } from '@nestjs/common';

const startedAt = process.cpuUsage();
let requestCount = 0;
let requestErrors = 0;
let requestDurationSeconds = 0;

export function recordHttpRequest(statusCode: number, durationSeconds: number) {
  requestCount += 1;
  if (statusCode >= 500) requestErrors += 1;
  requestDurationSeconds += durationSeconds;
}

@Controller('metrics')
export class MetricsController {
  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  metrics() {
    const cpu = process.cpuUsage(startedAt);
    const cpuSeconds = (cpu.user + cpu.system) / 1_000_000;
    const rssBytes = process.memoryUsage().rss;
    return [
      '# HELP marketsense_http_requests_total Total HTTP requests handled by this API process.',
      '# TYPE marketsense_http_requests_total counter',
      `marketsense_http_requests_total ${requestCount}`,
      '# HELP marketsense_http_errors_total HTTP 5xx responses handled by this API process.',
      '# TYPE marketsense_http_errors_total counter',
      `marketsense_http_errors_total ${requestErrors}`,
      '# HELP marketsense_http_request_duration_seconds_sum Total request duration in seconds.',
      '# TYPE marketsense_http_request_duration_seconds_sum counter',
      `marketsense_http_request_duration_seconds_sum ${requestDurationSeconds}`,
      '# HELP marketsense_http_request_duration_seconds_count Total timed HTTP requests.',
      '# TYPE marketsense_http_request_duration_seconds_count counter',
      `marketsense_http_request_duration_seconds_count ${requestCount}`,
      '# HELP marketsense_process_resident_memory_bytes Resident memory of the API process.',
      '# TYPE marketsense_process_resident_memory_bytes gauge',
      `marketsense_process_resident_memory_bytes ${rssBytes}`,
      '# HELP marketsense_process_cpu_seconds_total CPU time used by the API process.',
      '# TYPE marketsense_process_cpu_seconds_total counter',
      `marketsense_process_cpu_seconds_total ${cpuSeconds}`,
      '',
    ].join('\n');
  }
}
