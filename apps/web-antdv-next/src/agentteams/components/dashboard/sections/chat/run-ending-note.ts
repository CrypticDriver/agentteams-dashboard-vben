export interface RunEndingPayload {
  kind: 'cancelled' | 'failed' | 'quiet';
  title: string;
}
