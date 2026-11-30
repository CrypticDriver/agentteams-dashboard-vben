/** SVG node colors, keyed by status. Callers pass their own table
 * (task-board statuses vs workflow statuses) so the renderer stays shared. */
export interface DagNodeColor {
  fill: string;
  stroke: string;
  text: string;
}
