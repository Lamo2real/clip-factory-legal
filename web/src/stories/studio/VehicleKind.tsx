// The kinds of vehicle in words (docs/CONTRACTS.md §45.47): Car, Truck, Bus, Motorbike, Plane, Boat. §67: the owner no
// longer picks one ("What is it?" is gone): the AI reads the kind from the photos, and a vehicle's family is always
// worked out from its body (VEHICLE_OF). These words name a draft's kind on its card.
import type { VehicleType } from "../api/types.ts";

/** The kinds, in the owner's order, with their words. */
export const VEHICLE_KINDS: { value: VehicleType; label: string }[] = [
  { value: "car", label: "Car" },
  { value: "truck", label: "Truck" },
  { value: "bus", label: "Bus" },
  { value: "motorbike", label: "Motorbike" },
  { value: "plane", label: "Plane" },
  { value: "boat", label: "Boat" },
];
