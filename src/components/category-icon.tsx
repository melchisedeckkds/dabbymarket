import type { ComponentType } from "react";
import { Shirt, Smartphone, Utensils, Sparkles, Sofa, Wrench, LayoutGrid, Package, Flame, Hammer, Car, Sprout, HeartPulse } from "lucide-react";

const ICONS: Record<string, ComponentType<{ size?: number; className?: string }>> = {
  Shirt, Smartphone, Utensils, Sparkles, Sofa, Wrench, LayoutGrid, Package, Flame, Hammer, Car, Sprout, HeartPulse,
};
export function CategoryIcon({ name, size = 20, className }: { name?: string | null; size?: number; className?: string }) {
  const Icon = (name && ICONS[name]) || Package;
  return <Icon size={size} className={className} />;
}
