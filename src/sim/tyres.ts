/**
 * Opony: mieszanka, zużycie i temperatura jednego kompletu oraz przyczepność, która z nich wynika.
 *
 * Wszystko liczy się z tego, co koła naprawdę robią (hamowanie, skręt, gaz), a nie z nazwy tempa. Tempo wpływa na opony
 * tylko dlatego, że kierowca jedzie wtedy bliżej granicy przyczepności. Same działania + - * / i pierwiastek.
 */
import { CAR, DT, isSlick, SURFACE, TYRES, WET, type Compound, type CompoundParams } from './params.ts';
import { brakeLimit, lateralLimit, resistance } from './profile.ts';
import type { Track } from './track.ts';

/** Komplet opon na aucie. Obiekt się nie zmienia: każdy krok tworzy nowy, więc kopia stanu auta jest bezpieczna. */
export interface Tyres {
  readonly compound: Compound;
  /** Numer kompletu w tym wyścigu: 0 to komplet ze startu. */
  readonly set: number;
  /** Droga auta w chwili założenia. */
  readonly fittedAt: number;
  /** 1: nowe, 0: skończone. */
  readonly wear: number;
  /** Temperatura w °C. */
  readonly temperature: number;
}

export const freshTyres = (compound: Compound, set: number, fittedAt: number): Tyres => ({
  compound,
  set,
  fittedAt,
  wear: 1,
  temperature: (TYRES.compounds[compound] as CompoundParams).blanket ?? TYRES.blanket,
});

/** Jedyny sposób zmiany kompletu. Nowe opony mają pełną kondycję i temperaturę koców grzewczych. */
export function fitTyres(car: { tyres: Tyres; readonly distance: number }, compound: Compound): void {
  if (!Object.hasOwn(TYRES.compounds, compound)) throw new Error('Nieznana mieszanka opon.');
  car.tyres = freshTyres(compound, car.tyres.set + 1, car.distance);
}

/** Jaka część przyczepności zostaje po zużyciu: długo spadek jest łagodny, a przy 5 procentach opona wyraźnie puszcza. */
export function wearGrip(wear: number): number {
  const late = wear < TYRES.cliffFrom ? 1 - wear / TYRES.cliffFrom : 0;
  const { wearLoss, cliffLoss, endFrom, endLow, endDrop, endLoss } = TYRES;
  const drop = wear >= endFrom ? 0 : wear <= endLow ? 1 : (endFrom - wear) / (endFrom - endLow);
  const end = wear < endLow ? 1 - wear / endLow : 0;
  return 1 - wearLoss * (1 - wear) - cliffLoss * late * late - endDrop * drop - endLoss * end;
}

/** Jaka część przyczepności zostaje przy tej temperaturze: w oknie pracy cała. */
export function heatGrip(compound: Compound, temperature: number): number {
  const { cold, hot, melt = 1 }: CompoundParams = TYRES.compounds[compound];
  const lost =
    temperature < cold
      ? Math.min((cold - temperature) * TYRES.coldLoss, TYRES.coldMost)
      : temperature > hot
        ? Math.min((temperature - hot) * TYRES.hotLoss * melt, TYRES.hotMost)
        : 0;
  return 1 - lost;
}

/** Mnożnik przyczepności: hamowania, skrętu i trakcji. 1 to nowa pośrednia opona w swoim oknie temperatury na suchym torze. */
export const tyreGrip = ({ compound, wear, temperature }: Tyres): number =>
  TYRES.compounds[compound].grip * wearGrip(wear) * heatGrip(compound, temperature);

/** Przyczepność nowej opony przy tej ilości wody (0..1), względem pośredniej na suchym torze. */
export function surfaceGrip(compound: Compound, water: number): number {
  const points: ReadonlyArray<readonly [number, number]> = isSlick(compound) ? SURFACE.slick : SURFACE[compound];
  let [w0, g0] = points[0]!;
  for (const [w, g] of points) {
    if (water <= w) return w === w0 ? g : g0 + ((g - g0) * (water - w0)) / (w - w0);
    [w0, g0] = [w, g];
  }
  return g0;
}
/** To samo jako mnożnik do tyreGrip: 1 przy warunkach, dla których podana jest przyczepność mieszanki. */
export const onWater = (compound: Compound, water: number): number =>
  surfaceGrip(compound, water) / (isSlick(compound) ? 1 : TYRES.compounds[compound].grip);
/** Przyczepność właściwych opon przy tej ilości wody: do tego kierowca porównuje swoje. */
export function bestGrip(water: number): number {
  const [a, b, c] = [surfaceGrip('M', water), surfaceGrip('I', water), surfaceGrip('W', water)];
  const most = a > b ? a : b;
  return most > c ? most : c;
}
/**
 * Asfalt widziany przez opony przy tej ilości wody: woda chłodzi, a słabsza przyczepność przenosi mniejszą siłę, więc
 * zużycie i ciepło maleją razem z nią. Przy wodzie 1 opona deszczowa ma dokładnie warunki stałej ulewy.
 */
export function asphaltAt({ wear, heat, rain = 1 }: Track['asphalt'], compound: Compound, water: number) {
  const hold = onWater(compound, water);
  return { wear: wear * (1 + (rain - 1) * water) * hold, heat: heat * (1 + (WET.heat - 1) * water) * hold };
}

/** Co auto robi w tym kroku: skręt toru jazdy (1/m, bez znaku) i jak bardzo jedzie w zawirowaniach za rywalem (0..1). */
export interface TyreUse {
  readonly speed: number;
  readonly acceleration: number;
  readonly bend: number;
  readonly dirty: number;
}

/** Jaka część przyczepności jest w użyciu: 1 to granica. Koło tarcia łączy skręt z hamowaniem albo gazem. */
export function tyreLoad({ speed: v, acceleration, bend }: Omit<TyreUse, 'dirty'>, grip: number): number {
  const across = (v * v * bend) / (lateralLimit(v) * grip);
  const force = acceleration + resistance(v);
  const along =
    force < 0 ? -force / (brakeLimit(v) * grip) : force / ((CAR.traction + CAR.tractionAero * v * v) * grip);
  const load = Math.sqrt(across * across + along * along);
  return load < TYRES.mostLoad ? load : TYRES.mostLoad;
}

/**
 * Zużycie i temperatura po czasie dt. Zużycie rośnie z czwartą potęgą obciążenia i prędkością, a ciepło z szóstą, więc
 * jazda na granicy kosztuje znacznie więcej niż spokojna. Słabsza opona przenosi mniejszą siłę, dlatego oba są też
 * proporcjonalne do przyczepności. Chłodzi powietrze: najlepiej na prostej.
 *
 * fourth, sixth: czwarta i szósta potęga obciążenia, osobno, bo prognoza liczy je jako średnie z dłuższego odcinka.
 */
export function ageTyres(
  tyres: Tyres,
  fourth: number,
  sixth: number,
  { speed, dirty }: Pick<TyreUse, 'speed' | 'dirty'>,
  { asphalt }: Pick<Track, 'asphalt'>,
  dt: number,
): Tyres {
  const { compound, wear, temperature } = tyres;
  const { wear: wearing, hot } = TYRES.compounds[compound];
  const grip = tyreGrip(tyres);
  const over = temperature > hot ? 1 + (temperature - hot) * TYRES.hotWear : 1;
  const left = wear - TYRES.wearRate * asphalt.wear * wearing * fourth * grip * over * speed * dt;
  // zawirowania odbierają docisk, a ten rośnie z kwadratem prędkości: w wolnej szykanie prawie nie mają czego odebrać
  const lost = dirty * Math.min(1, (speed * speed) / (TYRES.dirtyFull * TYRES.dirtyFull));
  const heat = TYRES.heatRate * asphalt.heat * sixth * grip * (1 + TYRES.dirtyHeat * lost);
  const cooling = (temperature - TYRES.air) * (TYRES.cooling + TYRES.coolingAir * speed);
  return { ...tyres, wear: left > 0 ? left : 0, temperature: temperature + (heat - cooling) * dt };
}

/** Jeden krok wyścigu. */
/** hold: jaka część przyczepności zostaje uszkodzonemu autu. Jedzie wolniej, ale opony pracują tak samo ciężko. */
export function useTyres(tyres: Tyres, use: TyreUse, track: Pick<Track, 'asphalt'>, hold = 1): Tyres {
  const load = tyreLoad(use, tyreGrip(tyres) * hold);
  const square = load * load;
  return ageTyres(tyres, square * square, square * square * square, use, track, DT);
}

export type TyreFeel = 'cold' | 'good' | 'hot';
/** Temperatura jednym słowem. */
export function tyreFeel({ compound, temperature }: Pick<Tyres, 'compound' | 'temperature'>): TyreFeel {
  const { cold, hot } = TYRES.compounds[compound];
  return temperature < cold ? 'cold' : temperature > hot ? 'hot' : 'good';
}
