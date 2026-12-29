import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import type { Game } from '../../app/game.ts';
import { readPicture } from '../../app/picture.ts';
import { cleanText, PLACES, SPONSOR_LENGTH, type Look, type Place } from '../../look/look.ts';

type Change = (sponsors: Look['sponsors']) => void;
const PLACE_NAMES: Readonly<Record<Place, string>> = {
  boki: 'Boki',
  pokrywa: 'Pokrywa silnika',
  tyl: 'Tylne skrzydło',
  przod: 'Przednie skrzydło',
  nos: 'Nos',
  plytkiTyl: 'Płytki tylnego skrzydła',
  plytkiPrzod: 'Płytki przedniego skrzydła',
};

/** Napisy i obrazki na bolidzie. Kamera sama pokazuje miejsce, które gracz właśnie wypełnia. */
export const Sponsors = ({ game, look, change }: { game: Game; look: Look; change: Change }) => (
  <details className="sponsors">
    <summary>Sponsorzy i własne obrazki</summary>
    <p className="hint">Wpisz nazwę albo dodaj obrazek: wybierz plik, upuść go tutaj lub wklej przez Ctrl+V.</p>
    {PLACES.map((place) => (
      <Row key={place} {...{ game, look, place, change }} />
    ))}
  </details>
);

function Row({ game, look, place, change }: { game: Game; look: Look; place: Place; change: Change }) {
  const sponsor = look.sponsors[place];
  const image = sponsor && 'image' in sponsor ? sponsor.image : null;
  const text = sponsor && 'text' in sponsor ? sponsor.text : '';
  const [problem, setProblem] = useState('');
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  // obrazek wczytuje się chwilę, a w tym czasie gracz mógł zmienić coś innego
  const latest = useRef(look);
  latest.current = look;
  const id = `sponsor-${place}`;
  const set = (value: { text: string } | { image: string } | null): void => {
    const { [place]: _, ...rest } = latest.current.sponsors;
    change(value ? { ...rest, [place]: value } : rest);
    setProblem('');
  };
  const add = async (picture: Blob | null | undefined): Promise<void> => {
    if (!picture) return;
    game.showPlace(place);
    try {
      set({ image: await readPicture(picture) });
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  const picture = (data: DataTransfer): File | undefined =>
    [...data.files].find((f) => f.type.startsWith('image/')) ?? data.files[0];
  const paste = (e: ClipboardEvent): void => {
    const found = picture(e.clipboardData);
    if (!found) return;
    e.preventDefault();
    void add(found);
  };
  const drop = (e: DragEvent): void => {
    e.preventDefault();
    setOver(false);
    const found = picture(e.dataTransfer);
    if (found) void add(found);
    // przeciągnięcie prosto ze strony daje tylko adres, a cudza strona zwykle nie pozwala go pobrać
    else setProblem('Zapisz najpierw obrazek na dysku, a potem go wybierz.');
  };
  return (
    <div
      className={over ? 'over' : ''}
      data-place={place}
      onFocus={() => game.showPlace(place)}
      onPaste={paste}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <label htmlFor={id}>{PLACE_NAMES[place]}</label>
      {image ? (
        <img src={image} alt={`Obrazek: ${PLACE_NAMES[place]}`} />
      ) : (
        <input
          id={id}
          type="text"
          value={text}
          maxLength={SPONSOR_LENGTH}
          placeholder="puste"
          autoComplete="off"
          onChange={(e) => {
            const clean = cleanText(e.target.value);
            set(clean ? { text: clean } : null);
          }}
        />
      )}
      <button type="button" id={image ? id : undefined} onClick={() => file.current?.click()}>
        {image ? 'Zmień' : 'Obrazek'}
      </button>
      {image && (
        <button type="button" onClick={() => set(null)}>
          Usuń
        </button>
      )}
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void add(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {problem && <em role="alert">{problem}</em>}
    </div>
  );
}
