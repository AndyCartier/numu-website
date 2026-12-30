export function allowGrowthFilm(ready: boolean, reducedMotion: boolean, saveData: boolean) {
  return ready && !reducedMotion && !saveData
}
