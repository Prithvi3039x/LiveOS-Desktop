export type CategoryStyle = {
  label: string;
  dot: string;
  blockBg: string;
  blockText: string;
  blockBorder: string;
  pillClass: string;
};

export const CATEGORY_THEME: Record<string, CategoryStyle> = {
  development: {
    label: "Development",
    dot: "#3FB950",
    blockBg: "#1C4529",
    blockText: "#3FB950",
    blockBorder: "rgba(63, 185, 80, 0.34)",
    pillClass: "border-[#3FB950]/35 bg-[#1C4529]/70 text-[#3FB950]",
  },
  productivity: {
    label: "Productivity",
    dot: "#2DD4BF",
    blockBg: "#153B3B",
    blockText: "#2DD4BF",
    blockBorder: "rgba(45, 212, 191, 0.36)",
    pillClass: "border-[#2DD4BF]/35 bg-[#153B3B]/75 text-[#2DD4BF]",
  },
  education: {
    label: "Education",
    dot: "#58A6FF",
    blockBg: "#243F5F",
    blockText: "#58A6FF",
    blockBorder: "rgba(88, 166, 255, 0.34)",
    pillClass: "border-[#58A6FF]/35 bg-[#243F5F]/75 text-[#58A6FF]",
  },
  research: {
    label: "Research",
    dot: "#BC8CFF",
    blockBg: "#35284E",
    blockText: "#D2A8FF",
    blockBorder: "rgba(188, 140, 255, 0.34)",
    pillClass: "border-[#BC8CFF]/35 bg-[#35284E]/75 text-[#D2A8FF]",
  },
  communication: {
    label: "Communication",
    dot: "#D29922",
    blockBg: "#4A3B1A",
    blockText: "#D29922",
    blockBorder: "rgba(210, 153, 34, 0.34)",
    pillClass: "border-[#D29922]/35 bg-[#4A3B1A]/75 text-[#D29922]",
  },
  entertainment: {
    label: "Off-task",
    dot: "#F85149",
    blockBg: "#562527",
    blockText: "#F85149",
    blockBorder: "rgba(248, 81, 73, 0.34)",
    pillClass: "border-[#F85149]/35 bg-[#562527]/75 text-[#F85149]",
  },
  other: {
    label: "Other",
    dot: "#8B949E",
    blockBg: "#2B3038",
    blockText: "#8B949E",
    blockBorder: "rgba(110, 118, 129, 0.34)",
    pillClass: "border-[#30363D] bg-[#21262D] text-[#8B949E]",
  },
};

export function getCategoryTheme(category?: string | null): CategoryStyle {
  const key = String(category || "other").toLowerCase();
  return CATEGORY_THEME[key] || CATEGORY_THEME.other;
}
