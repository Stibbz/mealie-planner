import { useApp } from '../state';
import { Btn } from '../ui/fx';
import { I } from '../ui/icons';

/** Step 2 of 2: what is nearly always in the house (Meestal in huis). */
export function Staples() {
  const { s, set, foods } = useApp();
  const n = Object.keys(s.onb).length;
  const finish = (staples: Record<string, true>) =>
    set((st) => {
      const have = { ...st.have };
      const extra = { ...st.extra };
      Object.keys(staples).forEach((k) => {
        delete have[k];
        delete extra[k];
      });
      return { staples, have, extra, onboarded: true, screen: 'app', tab: 'kast' };
    });
  const flip = (k: string) =>
    set((st) => {
      const o = { ...st.onb };
      if (o[k]) delete o[k];
      else o[k] = true;
      return { onb: o };
    });
  return (
    <div className="onb">
      <div className="onb-card onb-wide">
        <p className="eyebrow">Stap 2 van 2</p>
        <h1 className="onb-h">Wat heb je meestal in huis?</h1>
        <p className="meta">De meest gebruikte ingrediënten uit je recepten. Wat je hier aanvinkt telt altijd mee, tot je het in de Keukenkast als op markeert.</p>
        <ul className="llist onb-list">
          {foods.slice(0, 24).map((f) => (
            <li key={f.k} className={`lrow ${s.onb[f.k] ? '' : ''}`}>
              <button type="button" className="lrow-b" aria-pressed={!!s.onb[f.k]} onClick={() => flip(f.k)}>
                <span className={`ring ${s.onb[f.k] ? 'on' : ''}`}>{s.onb[f.k] && <I n="check" s={14} w={3} />}</span>
                <span className="lrow-l">{f.label}</span>
                <span className="lrow-a">in {f.n} {f.n === 1 ? 'recept' : 'recepten'}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="onb-foot">
          <Btn variant="ghost" onClick={() => finish({})}>Overslaan</Btn>
          <Btn variant="primary" icon="check" onClick={() => finish({ ...s.onb })}>{n === 0 ? 'Klaar' : `Klaar · ${n} meestal in huis`}</Btn>
        </div>
      </div>
    </div>
  );
}
