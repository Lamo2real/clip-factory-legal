// Clips Funded's reel parts (CONTRACTS §101, styles/GLASS-CONTRACT.md "The reel parts"). Their CSS is
// styles/st-reel.css, loaded with every Clips Funded page by styles/stories.css. They are Clips Funded's own twins of
// Clip Factory's reel parts: nothing here imports web/src/components (ADR-76).
export { BuildIn, BUILD_CAP, type BuildInProps } from "./BuildIn.tsx";
export { CountStat, type CountStatProps } from "./CountStat.tsx";
export { easeCount, markStatSeen, REEL_COUNT_MS, seenStat, useReelCount } from "./count.ts";
export { IconTile, type IconTileProps, type IconTileSize } from "./IconTile.tsx";
export { IsoSlab, type IsoSlabProps, type IsoSlabState } from "./IsoSlab.tsx";
export { PickOne, type PickAnyProps, type PickOneProps, type PickOption } from "./PickOne.tsx";
export { SlateHeader, two, type SlateHeaderProps } from "./SlateHeader.tsx";
export { Stamp, STAMP_MS, type StampProps, type StampWord } from "./Stamp.tsx";
export { StepDots, stepDotsLabel, type StepDotsProps } from "./StepDots.tsx";
export { Tag, type TagProps } from "./Tag.tsx";
