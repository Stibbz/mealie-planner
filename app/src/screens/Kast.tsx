import { useMemo, useRef } from 'react';
import { baseDays, DAY_MS, DAYS_LONG, daysLeftN, shelfDays, status, TIERS, toggleIng, withDays, type Food, type Status } from '../lib/model';
import { useKeep } from '../lib/keep';
import { fuzzy, meant } from '../lib/search';
import { useApp } from '../state';
import { useReady, useUi } from '../ui/ctx';
import { Btn, Menu, PillTabs, Reveal, SearchExpand, SkelRows, Toggle } from '../ui/fx';
import { I } from '../ui/icons';
import { fly, Unfold, useGlide } from '../ui/motion';
import { Dot, Empty, Header } from '../ui/parts';

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const weekday = (d: Date) => `${DAYS_LONG[(d.getDay() + 6) % 7].slice(0, 2)} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
const OTHER = 'Overig';

export function Kast() {
  const { s, set, say, snap, foods: known, lab } = useApp();
  // Loose products ticked in the Caloriënteller are in no Mealie recipe, but they are in the house.
  const foods: Food[] = [...known, ...[...new Set([...Object.keys(s.have), ...Object.keys(s.staples)])].filter((k) => !known.some((f) => f.k === k)).map((k) => ({ k, label: lab(k), n: 0 }))];
  const { q, setQ } = useUi();
  const ready = useReady(!s.loading);
  const hasCats = foods.some((f) => f.cat);
  const [view, setView] = useKeep('kast.view', 'alles');
  const [picked, setSort] = useKeep<string | null>('kast.sort', null);
  const sort = picked ?? (hasCats ? 'cat' : 'gebruik');
  const [open, setOpen] = useKeep<string | null>('kast.open', null);

  const all = foods.map((f) => {
    const st = status(s, f.k);
    return { ...f, cat: f.cat ?? OTHER, st, left: st === 'have' ? daysLeftN(s, f.k) : 0 };
  });
  const haveN = all.filter((i) => i.st === 'have').length;
  const stapleN = all.filter((i) => i.st === 'altijd' || i.st === 'op').length;
  const soon = (i: (typeof all)[number]) => (i.st === 'have' && i.left <= 2) || i.st === 'op';
  const soonN = all.filter(soon).length;

  const list = all
    .filter((i) => fuzzy(q, i.label, i.cat))
    .filter((i) => view === 'alles' || (view === 'have' ? i.st === 'have' : view === 'bijna' ? soon(i) : i.st === 'altijd' || i.st === 'op'));
  const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'nl');
  if (sort === 'naam' || sort === 'cat') list.sort(byName);
  else if (sort === 'gebruik') list.sort((a, b) => b.n - a.n || byName(a, b));
  else if (sort === 'bijna') {
    const rank = (i: (typeof all)[number]) => (i.st === 'have' ? i.left : i.st === 'op' ? -1 : 99);
    list.sort((a, b) => rank(a) - rank(b) || byName(a, b));
  }

  const groups = useMemo(() => {
    if (sort !== 'cat') return [['', list] as const];
    const cats = [...new Set(list.map((i) => i.cat))].sort((a, b) => (a === OTHER ? 1 : b === OTHER ? -1 : a.localeCompare(b, 'nl')));
    return cats.map((c) => [c, list.filter((i) => i.cat === c)] as const);
  }, [sort, list]);

  const box = useRef<HTMLDivElement>(null);
  useGlide(box);
  const typo = q.trim() && !list.length ? meant(q, all.map((i) => i.label)) : null;
  const other = q.trim() && !list.length ? all.some((i) => fuzzy(q, i.label, i.cat)) : false;
  /** Something no recipe uses goes on the shopping list as it is typed. */
  const toList = () => {
    const name = q.trim();
    const u = snap();
    set((x) => {
      const dismissed = { ...x.dismissed };
      const bought = { ...x.bought };
      delete dismissed[name.toLowerCase()];
      delete bought[name.toLowerCase()];
      return { added: { ...x.added, [name.toLowerCase()]: Date.now() }, dismissed, bought };
    });
    say(`${name} staat op je lijst`, u);
    setQ('');
  };
  const tap = (k: string, label: string, from: Element | null) => {
    const before = status(s, k);
    const u = snap();
    set((st) => toggleIng(st, k));
    if (before === 'altijd') fly(from, '[data-k="lijst"]');
    if (before === 'altijd') say(`${label} is op en staat op je lijst`, u);
  };
  const setLife = (k: string, days: number) =>
    set((st) => {
      const extra = { ...st.extra };
      delete extra[k];
      return { life: withDays(st.life, k, days), extra };
    });
  const setStaple = (k: string, on: boolean) =>
    set((st) => {
      const staples = { ...st.staples };
      const out = { ...st.out };
      const have = { ...st.have };
      const extra = { ...st.extra };
      if (on) {
        staples[k] = true;
        delete have[k];
        delete extra[k];
      } else delete staples[k];
      delete out[k];
      return { staples, out, have, extra };
    });

  return (
    <div className="screen">
      <Header title="Keukenkast" sub={`${haveN} in huis · ${stapleN} meestal in huis · ${soonN} bijna op`}>
        <SearchExpand value={q} onChange={setQ} placeholder="Zoek ingrediënt" />
        <Menu
          label="Sorteren"
          icon="sort"
          text="Sorteer"
          heading="Sorteer op"
          items={[...(hasCats ? [['cat', 'Per categorie']] : []), ['gebruik', 'Meest gebruikt'], ['bijna', 'Bijna op eerst'], ['naam', 'Naam']].map(([k, l]) => ({
            label: l,
            checked: sort === k,
            onSelect: () => setSort(k),
          }))}
        />
      </Header>
      <div className="sticky-sub">
        <PillTabs
          label="Toon"
          role="radiogroup"
          value={view}
          onChange={setView}
          items={[
            { k: 'alles', label: 'Alles' },
            { k: 'have', label: 'In huis', badge: haveN },
            { k: 'bijna', label: 'Bijna op', badge: soonN },
            { k: 'altijd', label: 'Meestal' },
          ]}
        />
      </div>
      <ul className="legend" aria-label="Wat de schuifjes betekenen">
        <li><Dot st="have" /> In huis, gaat vanzelf uit</li>
        <li><Dot st="altijd" /> Meestal in huis</li>
        <li><Dot st="op" /> Op, staat op je lijst</li>
        <li><Dot st="none" /> Niet in huis</li>
      </ul>
      <Reveal ready={ready} label="Ingrediënten laden uit Mealie" skeleton={<SkelRows n={8} h={58} />}>
        {list.length === 0 ? (
          <Empty
            icon="kast"
            title={q ? `Niets gevonden voor “${q}”` : foods.length ? 'Niets in deze weergave' : 'Nog geen ingrediënten'}
            text={!foods.length ? 'De lijst komt uit de ingrediënten van je recepten in Mealie.' : other ? 'Het staat wel in je keukenkast, maar niet in deze weergave.' : typo ? 'Misschien een tikfout?' : q ? 'Dit zit niet in een van je recepten. Je kunt het wel op je lijst zetten.' : 'Zet iets aan bij Alles, dan verschijnt het hier.'}
            action={!foods.length ? undefined
              : other || !q ? <Btn variant="ghost" onClick={() => setView('alles')}>Toon alles</Btn>
              : typo ? <Btn variant="ghost" icon="search" onClick={() => setQ(typo)}>Zoek op {typo}</Btn>
              : <Btn variant="ghost" icon="plus" onClick={toList}>Zet {q.trim()} op je lijst</Btn>}
          />
        ) : (
          <div ref={box} className="glide-box">
          {(q || view !== 'alles') && <p className="count" role="status"><b>{list.length}</b> van {all.length} ingrediënten<button type="button" className="link" onClick={() => (setQ(''), setView('alles'))}>Alles tonen</button></p>}
          {groups.map(([cat, items]) => (
            <section key={cat || 'all'} className="kgroup">
              {cat && <h2 className="ghead">{cat}<span>{items.filter((i) => i.st === 'have' || i.st === 'altijd').length} van {items.length}</span></h2>}
              <ul className="klist">
                {items.map((i) => (
                  <KRow
                    key={i.k}
                    k={i.k}
                    label={i.label}
                    st={i.st}
                    left={i.left}
                    n={i.n}
                    open={open === i.k}
                    onOpen={(o) => setOpen(o ? i.k : null)}
                    onTap={(from) => tap(i.k, i.label, from)}
                    onLife={(d) => setLife(i.k, d)}
                    onStaple={(on) => {
                      const u = snap();
                      setStaple(i.k, on);
                      say(`${i.label} ${on ? 'staat nu bij Meestal in huis' : 'is niet meer Meestal in huis'}`, u);
                    }}
                  />
                ))}
              </ul>
            </section>
          ))}
          </div>
        )}
      </Reveal>
      <p className="help">Tik een ingrediënt om het aan of uit te zetten. Met de knop rechts kies je hoe lang het meestal in huis blijft, of zet je het bij Meestal in huis.</p>
    </div>
  );
}

function KRow({ k, label, st, left, n, open, onOpen, onTap, onLife, onStaple }: {
  k: string; label: string; st: Status; left: number; n: number; open: boolean;
  onOpen: (o: boolean) => void; onTap: (from: Element | null) => void; onLife: (d: number) => void; onStaple: (on: boolean) => void;
}) {
  const { s } = useApp();
  const days = baseDays(s, k);
  const staple = st === 'altijd' || st === 'op';
  const end = st === 'have' ? new Date(s.have[k] + shelfDays(s, k) * DAY_MS) : null;
  const sub =
    st === 'have' ? (left <= 2 ? `Nog ${left} ${left === 1 ? 'dag' : 'dagen'}` : `In huis tot ${weekday(end!)}`)
    : st === 'altijd' ? 'Meestal in huis'
    : st === 'op' ? 'Op · staat op je lijst'
    : `In ${n} ${n === 1 ? 'recept' : 'recepten'}`;
  const until = new Date(Date.now() + days * DAY_MS);
  return (
    <li data-g={k} className={`krow ${open ? 'open' : ''} st-${st}`}>
      <div className="krow-main">
        <button type="button" className="krow-tap" role="switch" aria-checked={st === 'have' || st === 'altijd'} onClick={(e) => onTap(e.currentTarget.querySelector('.dot'))}>
          <Dot st={st} />
          <span className="krow-t">
            <span className="krow-l">{label}</span>
            <span className={`krow-s ${st === 'have' && left <= 2 ? 'warn' : ''}`}>{sub}</span>
          </span>
        </button>
        <button type="button" className="krow-more" aria-expanded={open} onClick={() => onOpen(!open)}>
          <span>{staple ? 'Vast' : `${days} d`}</span>
          <I n="chevronDown" s={16} w={2.4} />
        </button>
      </div>
      <Unfold open={open}>
        <div className="krow-panel">
          {!staple && (
            <>
              <p className="kp-h">Hoe lang heb je {label.toLowerCase()} meestal in huis?</p>
              <PillTabs
                label="Duur"
                role="radiogroup"
                className="pills-sm"
                value={TIERS.find((t) => t.days === days) ? String(days) : ''}
                onChange={(v) => onLife(+v)}
                items={TIERS.map((t) => ({ k: String(t.days), label: `${t.label} · ${t.days} d` }))}
              />
              <div className="kp-step">
                <button type="button" className="icon-btn with-l" onClick={() => onLife(Math.max(1, days - 1))}><I n="minus" s={16} /><span className="ib-l">Dag korter</span></button>
                <b>{days} d</b>
                <button type="button" className="icon-btn with-l" onClick={() => onLife(Math.min(60, days + 1))}><I n="plus" s={16} /><span className="ib-l">Dag langer</span></button>
              </div>
              <p className="kp-preview" aria-live="polite">
                {st === 'have' ? 'Gaat vanzelf uit op ' : 'Zet je het aan, dan staat het in huis tot '}
                <b>{weekday(st === 'have' ? new Date(s.have[k] + days * DAY_MS) : until)}</b>. Geen houdbaarheidsdatum, wel een schatting zodat je keukenkast klopt.
              </p>
            </>
          )}
          <Toggle
            id={`st-${k}`}
            on={staple}
            label="Meestal in huis"
            hint="Telt altijd mee. Markeer je het als op, dan komt het op je lijst."
            onChange={onStaple}
          />
        </div>
      </Unfold>
    </li>
  );
}
