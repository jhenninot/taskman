import { ChevronDown, ChevronUp, ChevronsUp, Equal, Info, OctagonX, TriangleAlert } from 'lucide-vue-next';
import * as base from './priority.js';

const ICONS = {
  low: ChevronDown, medium: Equal, high: ChevronUp, urgent: ChevronsUp,
  none: null, minor: Info, major: TriangleAlert, blocking: OctagonX,
};
const withIcon = (x) => ({ ...x, icon: ICONS[x.key] });

/** Priorities and importances with their Lucide icon (option A, « chevrons »). */
export const PRIORITIES = base.PRIORITIES.map(withIcon);
export const IMPORTANCES = base.IMPORTANCES.map(withIcon);
export const priorityOf = (t) => withIcon(base.priorityOf(t));
export const importanceOf = (t) => withIcon(base.importanceOf(t));
