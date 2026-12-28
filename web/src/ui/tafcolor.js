// The iPad's taf colours (Theme.tafColors): six, by the same index, wrapped as Theme.tafColor wraps it.
export const TAF_COLORS = 6;
export const tafColorClass = (index) => "c" + ((((index ?? 0) % TAF_COLORS) + TAF_COLORS) % TAF_COLORS);
