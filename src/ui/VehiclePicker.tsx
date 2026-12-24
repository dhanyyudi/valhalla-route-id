import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Profile } from '../core/request-builder';
import { PROFILE_LABELS, SLOW_PROFILES, useScenario } from '../state/scenario';
import { Icon } from './kit';

/** The NusaRoad vehicle icons, plus a scooter in the same stroke. */
const ICONS: Record<Profile, ReactNode> = {
  auto: (
    <>
      <path d="M4.5 16.5H3a1 1 0 0 1-1-1V13a2 2 0 0 1 1.6-2l2.4-.5 2.4-3.6A2 2 0 0 1 10 6h4.6a2 2 0 0 1 1.5.7l3.2 3.8 1.2.4a2 2 0 0 1 1.5 2v2.6a1 1 0 0 1-1 1h-1.5M9.5 16.5h5" />
      <path d="M6 10.5h13M12.5 6v4.5" />
      <circle cx="7" cy="16.5" r="2.3" />
      <circle cx="17" cy="16.5" r="2.3" />
    </>
  ),
  motorcycle: (
    <>
      <circle cx="5" cy="16.5" r="3" />
      <circle cx="19" cy="16.5" r="3" />
      <path d="M5 16.5l3.5-4.5h6L12 16.5H8M14.5 12l1.5-2.5M19 16.5L15.2 6.5H12.5M3.5 10h4l1.5 2" />
    </>
  ),
  motor_scooter: (
    <>
      <circle cx="6.5" cy="17.5" r="2.3" />
      <circle cx="19" cy="17.5" r="2.3" />
      <path d="M4.2 17.5H3v-2A4.5 4.5 0 0 1 7.5 11H11l1.2 4.5h2.6l1.7-3L15 5h-2.5" />
      <path d="M16.5 12.5a5 5 0 0 1 2.5 2.7M8.8 17.5h4.7a2 2 0 0 0 1.3-2M4.5 8.5H11" />
    </>
  ),
  truck: (
    <>
      <path d="M4.5 17H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h10.5a1 1 0 0 1 1 1v11H9.5" />
      <path d="M14.5 9h3.6a1 1 0 0 1 .8.4l2.8 3.6a1 1 0 0 1 .3.7V16a1 1 0 0 1-1 1h-1.5" />
      <circle cx="7" cy="17" r="2.3" />
      <circle cx="17" cy="17" r="2.3" />
    </>
  ),
  bicycle: (
    <>
      <circle cx="5.5" cy="16" r="3.7" />
      <circle cx="18.5" cy="16" r="3.7" />
      <path d="M5.5 16l3.8-7h6L11.5 16h-6M9.3 9l2.2 7M18.5 16L15 6.5h2.5M7.8 6.5h3M8.6 6.5L9.3 9" />
    </>
  ),
  pedestrian: (
    <>
      <circle cx="13" cy="4" r="1.8" />
      <path d="M8 12l1.2-3.4L12.5 8l1.5 3.5 3 1.2M12.5 8l-1.3 6 3 3 1 4.5M11.2 14l-1 3.5L7.5 21.5" />
    </>
  ),
};

const PROFILES = Object.keys(PROFILE_LABELS) as Profile[];

/** The list can open below the visible part of the panel. Defined here so that it runs on opening only, not on every render. */
const showList = (list: HTMLElement | null) => list?.scrollIntoView({ block: 'nearest' });

function Vehicle({ profile }: { profile: Profile }) {
  return (
    <>
      <svg className="shrink-0" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {ICONS[profile]}
      </svg>
      {PROFILE_LABELS[profile]}
      {SLOW_PROFILES.includes(profile) ? <span className="font-mono text-[11px] font-normal text-text-muted">lambat</span> : null}
    </>
  );
}

/** A native select cannot show icons, so this is a combobox whose focus stays on the button. */
export function VehiclePicker() {
  const profile = useScenario(state => state.profile);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const show = () => {
    setActive(PROFILES.indexOf(profile));
    setOpen(true);
  };
  const pick = (chosen: Profile) => {
    setOpen(false);
    if (chosen !== profile) useScenario.getState().setProfile(chosen);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // Ctrl or Cmd with Enter calculates the route.
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const last = PROFILES.length - 1;
    const go = (index: number) => {
      event.preventDefault();
      if (open) setActive(Math.max(0, Math.min(last, index)));
      else show();
    };
    if (event.key === 'ArrowDown') go(active + 1);
    else if (event.key === 'ArrowUp') go(active - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(last);
    else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    } else if ((event.key === 'Enter' || event.key === ' ') && open) {
      event.preventDefault();
      pick(PROFILES[active]);
    } else if (event.key.length === 1 && event.key !== ' ') {
      const from = open ? active : PROFILES.indexOf(profile);
      const hit = PROFILES.map((_, step) => (from + 1 + step) % PROFILES.length)
        .find(index => PROFILE_LABELS[PROFILES[index]].toLowerCase().startsWith(event.key.toLowerCase()));
      if (hit === undefined) return;
      setActive(hit);
      setOpen(true);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 text-[14px] leading-5">
      <span id={`${id}-label`} className="font-bold">Kendaraan</span>
      <div className="relative w-44 max-desk:w-48">
        <button
          type="button"
          role="combobox"
          data-testid="profile-select"
          aria-labelledby={`${id}-label`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? `${id}-list` : undefined}
          aria-activedescendant={open ? `${id}-${PROFILES[active]}` : undefined}
          className="field flex w-full items-center gap-2 text-left hover:bg-surface-sunken"
          onClick={() => (open ? setOpen(false) : show())}
          onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)}
        >
          <Vehicle profile={profile} />
          <span className={`ml-auto ${open ? 'rotate-180' : ''}`}><Icon size={12}><path d="m5 9 7 7 7-7" /></Icon></span>
        </button>
        {open ? (
          <ul
            id={`${id}-list`}
            ref={showList}
            role="listbox"
            aria-labelledby={`${id}-label`}
            // Keeps the focus on the button, so its blur does not close the list before the click.
            onMouseDown={event => event.preventDefault()}
            className="map-card absolute top-full right-0 z-20 mt-1.5 w-52 scroll-mb-32 p-1"
          >
            {PROFILES.map((value, index) => (
              <li
                key={value}
                id={`${id}-${value}`}
                role="option"
                data-testid={`profile-${value}`}
                aria-selected={value === profile}
                onClick={() => pick(value)}
                // Not mouseenter: the list can open under a mouse that is still, while the keyboard chooses.
                onMouseMove={() => setActive(index)}
                className={`flex h-9 cursor-pointer items-center gap-2 rounded-sm px-2 max-desk:h-11 max-desk:text-[16px] ${value === profile ? 'font-bold' : ''} ${index === active ? 'bg-surface-sunken' : ''}`}
              >
                <Vehicle profile={value} />
                {value === profile ? <span className="ml-auto"><Icon size={14}><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon></span> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
