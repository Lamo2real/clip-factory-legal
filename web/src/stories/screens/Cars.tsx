// Clips Funded › Vehicles (docs/CONTRACTS.md §45.42.10, shown as Vehicles since §45.47): the vehicle characters in
// their own place in the rail, right under Characters (the owner: "where are cars? i need cars as well", then "change
// to vehicle instead of cars", "or rather vehicles (in plural)"). The same characters as Characters (kind "car"), so a
// vehicle made anywhere is here: the vehicles as cards (each moving its own drawing), a big "Make a vehicle"
// (/stories/vehicles/new, §67: its outside and inside photos, the model on the chip and Design it, nothing else) and
// each vehicle's page (/stories/vehicles/{id}: its big moving drawing, Sounds and Name, its photos, Design with AI again
// from its photos, and Delete). /stories/cars… still opens the same pages. Characters shows the whole cast, each vehicle
// with its Vehicle tag. The route names (cars, car_new, car) and the kind ("car") never change.
// §66: every design job shows on Characters; Vehicles keeps showing its own, the new vehicles' jobs (§45.51), not the
// persons' and not the redesigns' (those show on their vehicle's page). §67: both show the same job card (its stage,
// its percent, Cancel); a job the server saved as a vehicle says Ready and opens that vehicle. §68: a vehicle's card
// shows its own photo (its photo picture) when it has one, else its moving drawing.
import "../styles/studio.css";
import "../styles/sd-cars.css";
import { A } from "../../components/ui.tsx";
import { useState } from "react";
import { useStoriesLoad } from "../load.ts";
import { storiesApi } from "../api/client.ts";
import { isCar } from "../api/types.ts";
import { DEFAULT_CAR } from "../engine/car.ts";
import { Glass } from "../glass/index.ts";
import { CarPreview } from "../preview/CarPreview.tsx";
import { CastPreview } from "../preview/CastPreview.tsx";
import { VehiclePhoto } from "../preview/VehiclePhoto.tsx";
import { storiesHref } from "../routes.ts";
import { useAiInfo } from "../studio/ai.tsx";
import { useArrival } from "../studio/arrive.ts";
import { Busy, Notice } from "../studio/kit.tsx";
import { CAR_MOVE_LINE } from "../studio/looks.ts";
import { count } from "../studio/words.ts";
import { ConfirmDelete, DesignJobCard, draftKind, useCastReload, useVehicleDrafts } from "../studio/VehicleDrafts.tsx";
import type { VehicleDraft } from "../api/types.ts";
import { StIcon } from "../ui.tsx";
import { Tag as ReelTag } from "../glass/reel/index.ts";
import { CastCard, CharacterPage, deleteAsks } from "./Characters.tsx";
import { EngineSoundsScreen } from "./EngineSounds.tsx";
import { NewVehicle } from "./NewVehicle.tsx";
import { VehicleDraftPage } from "./VehicleDraft.tsx";
import type { StoriesScreenProps } from "./types.ts";

export function CarsScreen({ ws, page }: StoriesScreenProps) {
  if (page.name === "car_new") return <NewVehicle ws={ws} />;
  if (page.name === "engine_sounds") return <EngineSoundsScreen ws={ws} />;
  if (page.name === "car_draft") return <VehicleDraftPage key={page.draftId} ws={ws} draftId={page.draftId} />;
  if (page.name === "car") return <CharacterPage key={page.characterId} ws={ws} characterId={page.characterId} place="cars" draftId={page.draft} />;
  return <CarGallery ws={ws} />;
}

/** The one big way to make a vehicle: the same words wherever it shows. */
function MakeCar() {
  return (
    <A data-press="strong" href={storiesHref({ name: "car_new" })} className="st-btn st-btn--main st-s-makecar st-s-makecar--big">
      <StIcon name="car" size={24} />
      Make a vehicle
    </A>
  );
}

function CarGallery({ ws }: { ws: string }) {
  // The same list (and the same remembered copy) as Characters: a vehicle is a character of kind "car".
  const list = useStoriesLoad(() => storiesApi().listCharacters(ws), ws, "st-characters");
  const cars = list.data?.filter(isCar) ?? null;
  // The vehicle drafts (a design that runs on the server) come first, and keep going when the owner is elsewhere.
  const all = useVehicleDrafts(ws);
  // §67: a job that saved itself as a vehicle adds a vehicle: the list is read again so its card shows at once.
  useCastReload(all.saved, list.reload);
  // Only the new vehicles' jobs (§66): a person's or a redesign's job is not a vehicle draft here.
  const drafts = { ...all, items: all.items.filter((d) => draftKind(d) === "car" && !d.characterId) };
  const info = useAiInfo(ws);
  const [asking, setAsking] = useState<VehicleDraft | null>(null);
  const none = !!cars && cars.length === 0 && drafts.loaded && drafts.items.length === 0;
  const some = !!cars?.length || drafts.items.length > 0;
  // The draft cards, then the vehicle cards, lift in, in one order, when the list first shows (studio/arrive.ts).
  const arriving = useArrival(!!cars && drafts.loaded);
  const draftCount = drafts.items.length;
  return (
    <section className="st-page st-studio st-s-make st-s-cars">
      <header className="st-s-head">
        <div className="st-plate st-s-head__text">
          <h1 className="st-s-head__title">Vehicles</h1>
          <p className="st-s-head__lede">Your vehicles. Each looks the same in every video.</p>
        </div>
        <div className="st-s-head__actions">
          {/* The engine sounds library (§45.54): every engine and rev preset, and the owner's own sounds. */}
          <A data-press="" href={storiesHref({ name: "engine_sounds" })} className="st-btn st-s-engines-link">
            <StIcon name="music" size={20} />
            Engine sounds
          </A>
          {some ? <MakeCar /> : null}
        </div>
      </header>
      {list.error && !list.data ? (
        <Notice tone="bad" action={<button data-press="" type="button" className="st-btn" onClick={() => void list.reload()}>Try again</button>}>
          {list.error}
        </Notice>
      ) : !cars ? (
        <Busy>Getting your vehicles…</Busy>
      ) : !drafts.loaded && cars.length === 0 ? (
        <Busy>Getting your vehicles…</Busy>
      ) : none ? (
        <Glass lens className="st-s-empty st-s-make-empty">
          <CarPreview car={DEFAULT_CAR} movementStyle="bouncy" move="drive" size={140} label="A red cartoon car driving" />
          <h2 className="st-s-empty__title">No vehicles yet</h2>
          <p className="st-s-empty__text">Add photos. Tap Make a vehicle.</p>
          <MakeCar />
        </Glass>
      ) : null}
      <span className="st-s-sr" role="status" aria-live="polite">
        {drafts.announce}
      </span>
      {drafts.items.length ? (
        <ul className="st-djc-list st-s-cars__jobs" aria-label="Vehicle designs">
          {drafts.items.map((d, i) => (
            <DesignJobCard
              key={d.draftId}
              i={i}
              arriving={arriving}
              draft={d}
              info={info}
              celebrateNow={drafts.fresh.has(d.draftId)}
              onTryAgain={() => void drafts.again(d)}
              onCancel={() => void drafts.cancel(d)}
              onDelete={() => (deleteAsks(d) ? setAsking(d) : void drafts.remove(d))}
            />
          ))}
        </ul>
      ) : null}
      {asking ? (
        <ConfirmDelete
          draft={asking}
          onKeep={() => setAsking(null)}
          onDelete={() => {
            const d = asking;
            setAsking(null);
            void drafts.remove(d);
          }}
        />
      ) : null}
      {cars && cars.length ? (
        <ul className="st-s-cast">
          {cars.map((c, i) => (
            <li key={c.characterId}>
              <CastCard href={storiesHref({ name: "car", characterId: c.characterId })} i={draftCount + i} arriving={arriving}>
                <span className="st-s-cast__stage">
                  {isCar(c) && c.photoPicture ? <VehiclePhoto picture={c.photoPicture} name={c.name} size={132} /> : <CastPreview c={c} size={132} label={`${c.name}, moving`} />}
                </span>
                <span className="st-s-cast__name">{c.name}</span>
                <span className="st-s-cast__line">{c.personality || c.description || CAR_MOVE_LINE[c.movementStyle]}</span>
                <span className="st-s-cast__tags">
                  {/* §101 S6, S15: the kind and the count as quiet mono tags. */}
                  <ReelTag>Vehicle</ReelTag>
                  <ReelTag>In {count(c.storyCount, "video")}</ReelTag>
                </span>
              </CastCard>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
