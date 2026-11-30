export interface ClusterStatusSnapshot {
  totalWorkers: number;
  totalTeams: number;
  totalHumans: number;
  kubeMode: boolean;
}

export interface VersionSnapshot {
  controller?: string;
  dashboard?: string;
}

export interface WorkerRow {
  name: string;
  phase?: string;
}

export function isClusterStatus(
  value: unknown,
): value is ClusterStatusSnapshot {
  return typeof value === 'object' && value !== null && 'totalWorkers' in value;
}
