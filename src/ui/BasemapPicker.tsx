import { useEffect, useRef, useState } from 'react';
import { BASEMAPS, useView, type Basemap } from '../state/view';
import dark from './basemaps/dark.webp';
import fiord from './basemaps/fiord.webp';
import liberty from './basemaps/liberty.webp';
import positron from './basemaps/positron.webp';
import { Icon } from './kit';

export const BASEMAP_NAMES: Record<Basemap, string> = { positron: 'Terang', liberty: 'Berwarna', fiord: 'Biru tua', dark: 'Gelap' };
/** Each picture is a render of that OpenFreeMap style. */
const IMAGES: Record<Basemap, string> = { positron, liberty, fiord, dark };

/** The look of the map under the route. Opens to the left, clear of the zoom buttons. */
export function BasemapPicker() {
  const basemap = useView(state => state.basemap);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    toggle.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={event => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={toggle}
        type="button"
        data-testid="basemap-toggle"
        aria-expanded={open}
        aria-controls={open ? 'basemap-choices' : undefined}
        aria-label={`Ganti basemap, sekarang ${BASEMAP_NAMES[basemap]}`}
        title="Ganti basemap"
        className="map-card flex size-[42px] items-center justify-center rounded-md hover:bg-surface-sunken max-desk:size-12"
        onClick={() => setOpen(!open)}
      >
        <Icon><path d="m12 3 9 5-9 5-9-5 9-5zM3 13l9 5 9-5" /></Icon>
      </button>
      {open ? (
        <div id="basemap-choices" role="group" aria-label="Basemap" className="map-card enter absolute top-0 right-full mr-2.5 grid w-[212px] grid-cols-2 gap-2 p-2">
          {BASEMAPS.map(id => (
            <button
              key={id}
              type="button"
              data-testid={`basemap-${id}`}
              aria-pressed={id === basemap}
              className="group flex flex-col gap-0.5 rounded-sm"
              onClick={() => { useView.getState().setBasemap(id); close(); }}
            >
              <img src={IMAGES[id]} alt="" width={88} height={60} className="h-auto w-full rounded-sm border-2 border-border group-hover:border-info-ink group-aria-pressed:shadow-[0_0_0_2px_#E8825F]" />
              <span className="w-full text-center text-[12px] leading-[18px] group-aria-pressed:font-bold group-aria-pressed:underline">{BASEMAP_NAMES[id]}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
