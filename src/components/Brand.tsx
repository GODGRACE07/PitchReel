import { Aperture } from 'lucide-react';
export default function Brand({ compact = false }: { compact?: boolean }) { return <span className="brand"><span className="brand-mark"><Aperture size={compact ? 19 : 22} strokeWidth={2.5}/></span>{!compact && <span>Pitch<span>Reel</span></span>}</span>; }
