// The reel look's shared parts for Clip Factory (CONTRACTS §100.2). Styles: styles/reel.css. Clips Funded has its own
// twins on its own tokens (stories/glass/reel/), and neither app imports the other's (ADR-76).
export { StepDots, dotStates, stepLabel, stepPair, type DotState, type StepDotsProps } from "./StepDots.tsx";
export { SlateHeader, type SlateHeaderProps } from "./SlateHeader.tsx";
export { CountStat, type CountStatProps } from "./CountStat.tsx";
export { IconTile, type TileSize } from "./IconTile.tsx";
export { Tag, Caption } from "./Tag.tsx";
export { Stamp, STAMP_WORDS, type StampWord } from "./Stamp.tsx";
export { BuildIn, BUILD_CAP } from "./BuildIn.tsx";
export { FillGrid, fillCells, MAX_CELLS } from "./FillGrid.tsx";
export { PickOne, type PickOption } from "./PickOne.tsx";
export { BeatBars, MAX_TICKS, type Beat, type BeatBarsProps } from "./BeatBars.tsx";
export { IsoSlab, type SlabState } from "./IsoSlab.tsx";
