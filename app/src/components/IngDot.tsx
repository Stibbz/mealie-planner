import type { Status } from '../lib/model';
import { Icon } from './Icon';

// Status chip in front of a recipe ingredient: green check (in huis), violet
// infinity (meestal in huis), red plus/x (ontbreekt / op), dashed (optioneel).
export function IngDot({ st, opt }: { st: Status; opt: boolean }) {
  const miss = st === 'none' || st === 'op';
  if (opt && miss)
    return (
      <span aria-hidden="true" className="ingdot ingdot-opt">
        <Icon name="plus" size={12} stroke={2.4} />
      </span>
    );
  if (miss)
    return (
      <span aria-hidden="true" className="ingdot ingdot-miss">
        {st === 'op' ? <Icon name="x" size={13} stroke={3} /> : <Icon name="plus" size={14} stroke={3} />}
      </span>
    );
  if (st === 'altijd')
    return (
      <span aria-hidden="true" className="ingdot ingdot-altijd">
        <Icon name="infinity" size={13} stroke={1.7} />
      </span>
    );
  return (
    <span aria-hidden="true" className="ingdot ingdot-have">
      <Icon name="check" size={14} stroke={3} />
    </span>
  );
}

export const isMissing = (st: Status) => st === 'none' || st === 'op';
