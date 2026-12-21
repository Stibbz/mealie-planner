import { useState, type FormEvent } from 'react';
import { useApp } from '../state';
import { Btn, PillTabs } from '../ui/fx';
import { I } from '../ui/icons';

/** Log in to Mealie: the first of two steps. The prototype has no login, so this follows its form style. */
export function Connect() {
  const { s, set, connect } = useApp();
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [tok, setTok] = useState('');
  const login = s.auth === 'login';
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!s.connecting) void connect(user, pw, tok);
  };
  return (
    <div className="onb">
      <form className="onb-card" onSubmit={submit} noValidate>
        <div className="brand"><span className="brand-mark"><I n="koken" s={18} w={2.2} /></span>Foodplanner</div>
        <p className="eyebrow">Stap 1 van 2</p>
        <h1 className="onb-h">Verbind met je Mealie</h1>
        <p className="meta">Je recepten blijven in Mealie. Hier zie je wat je kunt koken met wat je in huis hebt, plan je je week en tel je je calorieën.</p>
        <div className="field">
          <label htmlFor="c-srv">Adres van je Mealie-server</label>
          <input id="c-srv" type="url" inputMode="url" autoComplete="url" value={s.server} placeholder="https://mealie.voorbeeld.nl" onChange={(e) => set({ server: e.target.value })} />
        </div>
        <PillTabs label="Manier van inloggen" value={s.auth} onChange={(k) => set({ auth: k as 'login' | 'token' })}
          items={[{ k: 'login', label: 'Inloggen' }, { k: 'token', label: 'API-token' }]} />
        {login ? (
          <>
            <div className="field">
              <label htmlFor="c-usr">Mealie-e-mail of -gebruikersnaam</label>
              <input id="c-usr" autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="c-pw">Mealie-wachtwoord</label>
              <input id="c-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </div>
            <p className="meta">Log je in Mealie met Authentik in en heb je geen wachtwoord? Stel er een in via Mealie › Profiel, of gebruik een API-token.</p>
          </>
        ) : (
          <div className="field">
            <label htmlFor="c-tok">API-token</label>
            <input id="c-tok" type="password" placeholder="Plak je token" value={tok} onChange={(e) => setTok(e.target.value)} />
            <span className="field-msg">Maak een token aan in Mealie onder Profiel › API-tokens.</span>
          </div>
        )}
        {s.connectError && <p role="alert" className="field-msg err">{s.connectError}</p>}
        <Btn variant="primary" icon="link" full disabled={s.connecting} onClick={() => submit()}>
          {s.connecting ? 'Recepten ophalen…' : 'Verbinden'}
        </Btn>
        <button type="submit" hidden />
      </form>
    </div>
  );
}
