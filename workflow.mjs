export function getStepImageInputs(index, previousImage, anchorImage) {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError("Step index must be a non-negative integer.");
  }
  if (typeof anchorImage !== "string" || !anchorImage) {
    throw new TypeError("An anchor image is required for every drawing step.");
  }
  if (index === 0) return [anchorImage];
  if (typeof previousImage !== "string" || !previousImage) {
    throw new TypeError("A previous step image is required after the first step.");
  }
  return [previousImage, anchorImage];
}
