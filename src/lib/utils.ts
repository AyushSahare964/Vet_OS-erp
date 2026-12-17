import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Frame shared by the consultation form and its billing step, so switching between them does not flash. */
export const STEP_DIALOG =
  "w-[98vw] max-w-[1600px] h-[94vh] max-h-[94vh] !animate-none [&>*]:animate-in [&>*]:fade-in-0 [&>*]:duration-300";
