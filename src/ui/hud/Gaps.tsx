/** Odstępy do sąsiadów w zaawansowanym HUD-zie: kto się zbliża, jak szybko i kiedy dojdzie do kontaktu. */
import { Emblem } from './icons.tsx';
import { pl, type GapsModel, type Side } from './model.ts';
import { quiet } from './quiet.ts';

export function Rate({ value, good, bare }: { value: number; good: boolean; bare?: boolean }) {
  return (
    <span className={good ? 'rate good' : 'rate bad'}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path
          d={value < 0 ? 'M1 2l5 4 5-4v3.500L6 9.500 1 5.500z' : 'M1 10l5-4 5 4V6.500L6 2.500 1 6.500z'}
          fill="currentColor"
        />
      </svg>
      {pl(Math.abs(value), 2)} s{bare ? '/okr.' : ' na okr.'}
    </span>
  );
}

function Spark({ v }: { v: readonly number[] }) {
  const low = Math.min(...v);
  const high = Math.max(...v, low + 0.1);
  const spots = v.map((x, i) => [4 + (i * 88) / (v.length - 1), 25 - ((x - low) / (high - low)) * 20] as const);
  const [x, y] = spots.at(-1)!;
  return (
    <svg className="spark" viewBox="0 0 96 30" aria-hidden="true">
      <path d={`M${spots.map((p) => p.map((q) => q.toFixed(1)).join(' ')).join('L')}`} />
      <circle cx={x} cy={y} r="3.500" />
    </svg>
  );
}

function Cell({ side, title, empty, strip }: { side: Side | null; title: string; empty: string; strip: boolean }) {
  return (
    <div className={side ? 'gc' : 'gc none'}>
      <small>{title}</small>
      {!side ? (
        <p>{empty}</p>
      ) : (
        <>
          <p>
            <Emblem of={side.livery} small />
            <b>{side.code}</b>
            <strong>{side.gap}</strong>
          </p>
          {!strip && side.history.length > 1 && <Spark v={side.history} />}
          <span className="trend">
            {(!strip || side.rate === null) && <i>{side.word}</i>}
            {side.rate !== null && <Rate value={side.rate} good={side.good} bare={strip} />}
          </span>
          {!strip && side.contact !== null && <em>kontakt za ok. {side.contact} okr.</em>}
        </>
      )}
    </div>
  );
}

export const Gaps = quiet(function Gaps({ m, strip }: { m: GapsModel; strip: boolean }) {
  return (
    <section id="gaps" className={strip ? 'strip' : ''} aria-label="Odstępy">
      {!strip && (
        <header title="Porównanie z odstępem w tym samym miejscu toru okrążenie temu">
          <b>Odstępy</b> <small>zmiana przez okrążenie</small>
        </header>
      )}
      <Cell side={m.front} title={strip ? 'Przed' : 'Przed Tobą'} empty="Prowadzisz" strip={strip} />
      <Cell side={m.back} title={strip ? 'Za' : 'Za Tobą'} empty="Nikogo" strip={strip} />
    </section>
  );
});
