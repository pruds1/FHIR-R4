export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) {
    return '—';
  }
  if (ms < 1000) {
    return `${ms} ms`;
  }
  return `${(ms / 1000).toFixed(1)} s`;
}

export function formatWhen(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString();
}

export function statusColor(status: string): 'success' | 'error' | 'warning' | 'info' | 'default' {
  if (status === 'COMPLETED') {
    return 'success';
  }
  if (status === 'FAILED' || status === 'DEAD_LETTER') {
    return 'error';
  }
  if (status === 'RETRYING') {
    return 'warning';
  }
  if (status === 'SUBMITTING' || status === 'VALIDATED' || status === 'TRANSFORMED') {
    return 'info';
  }
  return 'default';
}

export function bundleEntries(bundle: unknown): Array<{ resourceType: string; id?: string; reference?: string }> {
  if (!bundle || typeof bundle !== 'object' || !('entry' in bundle)) {
    return [];
  }
  const entries = (bundle as { entry?: unknown[] }).entry ?? [];
  return entries.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || !('resource' in entry)) {
      return [];
    }
    const resource = (entry as { resource?: { resourceType?: string; id?: string } }).resource;
    if (!resource?.resourceType) {
      return [];
    }
    return [{ resourceType: resource.resourceType, id: resource.id }];
  });
}
