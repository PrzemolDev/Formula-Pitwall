/** Prognoza przed startem przy zmiennej pogodzie: jak jest teraz i co może się zmienić. Ta sama dla każdego w pokoju. */
import type { Snapshot } from '../../app/game.ts';
import { trackInfo } from '../../sim/track.ts';
import { fallingOf } from '../../sim/weather.ts';
import { aheadText, FALLING, percent } from '../weather.ts';
import { Ic } from './parts.tsx';

export function Forecast({ s }: { s: Snapshot }) {
  const { forecast } = s;
  if (!forecast) return null;
  const plan = s.net?.room ?? s.plan;
  const { lap } = trackInfo(plan.track);
  const now = fallingOf(forecast.rain);
  const ahead = forecast.outlook.filter((a) => a.from < plan.laps * lap);
  return (
    <p className="hint sky" data-forecast>
      <Ic name={now === 'none' ? 'shift' : 'rain'} />
      <span>
        <b>Na starcie: {now === 'none' ? (forecast.cloud > 0.5 ? 'sucho, pochmurno' : 'sucho') : FALLING[now]}.</b>{' '}
        {ahead.length
          ? ahead
              .map((a) => {
                const falling = fallingOf(a.rain);
                return `${aheadText(falling, a.from / lap, a.to / lap)} (szansa ok. ${percent(a.chance)}).`;
              })
              .join(' ')
          : 'Na razie nie widać zmian.'}
      </span>
    </p>
  );
}
