import { Icon } from '../components/Icon';
import { useApp } from '../state';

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
      return { staples, have, extra, onboarded: true, screen: 'app', tab: 'voorraad' };
    });
  return (
    <div className="screen-col">
      <div className="screen-scroll">
        <div className="staples-head">
          <p className="eyebrow">Stap 2 van 2</p>
          <h1 className="display-30">Wat heb je meestal in huis?</h1>
          <p className="lede">De meest gebruikte ingrediënten uit je recepten. Wat je hier aanvinkt, telt altijd mee tot je het als op markeert.</p>
        </div>
        <ul className="list list-staples">
          {foods.slice(0, 24).map((f) => {
            const on = !!s.onb[f.k];
            return (
              <li key={f.k} className="list-item">
                <button
                  type="button"
                  aria-pressed={on}
                  className="row-btn row-56"
                  onClick={() =>
                    set((st) => {
                      const o = { ...st.onb };
                      if (o[f.k]) delete o[f.k];
                      else o[f.k] = true;
                      return { onb: o };
                    })
                  }
                >
                  {on ? (
                    <span aria-hidden="true" className="dot26 dot-altijd">
                      <Icon name="infinity" size={14} stroke={1.7} />
                    </span>
                  ) : (
                    <span aria-hidden="true" className="dot26 dot-off" />
                  )}
                  <span className="row-text">
                    <span className="row-label">{f.label}</span>
                    <span className="row-sub">
                      in {f.n} {f.n === 1 ? 'recept' : 'recepten'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="footer-bar">
        <button type="button" className="btn-primary btn-52" onClick={() => finish({ ...s.onb })}>
          {n === 0 ? 'Klaar' : `Klaar · ${n} meestal in huis`}
        </button>
        <button type="button" className="btn-text btn-44" onClick={() => finish({})}>
          Overslaan
        </button>
      </div>
    </div>
  );
}
