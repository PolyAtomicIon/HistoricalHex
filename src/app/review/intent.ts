// «Мой разбор» с экрана конца партии: игра уходит на главную, а главная сразу открывает разбор этой партии.
let pending = false;
export const askReviewLatest = () => {
  pending = true;
};
/** Забрать намерение (один раз). */
export const takeReviewLatest = (): boolean => {
  const p = pending;
  pending = false;
  return p;
};
