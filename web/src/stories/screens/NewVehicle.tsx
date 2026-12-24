// Clips Funded › New vehicle (/stories/vehicles/new, and /stories/characters/new?kind=car). §67, the owner: "just paste
// or attach images, and that's it. And then AI will design the car ... for me." The page has the Outside and Inside
// photo strips (drop, paste, Add photos; 6 + 4, 8 in all), the model chip and one main button, Design it. Nothing else:
// no kind to pick, no words, no name (the AI reads the kind from the photos and names it; it can be renamed later).
// Design it starts the design job and opens the job's own page (its percent), which the owner may leave: the server
// saves the vehicle by itself when it is ready.
import "../styles/studio.css";
import "../styles/sd-cars.css";
import { A } from "../../components/ui.tsx";
import { storiesHref } from "../routes.ts";
import { useAiInfo } from "../studio/ai.tsx";
import { CarDesign } from "../studio/Design.tsx";

export function NewVehicle({ ws }: { ws: string }) {
  const info = useAiInfo(ws);
  return (
    <section className="st-page st-studio st-s-make st-s-newcar">
      <header className="st-s-head">
        <div className="st-plate st-s-head__text">
          <A data-press="" href={storiesHref({ name: "cars" })} className="st-s-back st-s-back--orb">
            <span className="st-s-back__orb">‹</span> Vehicles
          </A>
          <h1 className="st-s-head__title">New vehicle</h1>
          <p className="st-s-head__lede">Add photos. Tap Design it.</p>
        </div>
      </header>
      <CarDesign ws={ws} info={info} />
    </section>
  );
}
