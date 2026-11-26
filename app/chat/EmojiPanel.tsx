'use client';
import { lazy, Suspense, useRef, useState } from 'react';
import { X } from 'lucide-react';
const Picker = lazy(() => import('emoji-picker-react'));
export default function EmojiPanel({ onChoose, onClose, order, onOrder, reaction }: {
  onChoose: (emoji: string) => void; onClose: () => void; order: string[]; onOrder: (order: string[]) => void; reaction: boolean;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drag = useRef<number | null>(null);
  const moved = useRef(false);
  const [dragging, setDragging] = useState(false);
  function stop() { if (timer.current) clearTimeout(timer.current); timer.current = null; drag.current = null; setDragging(false); }
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={reaction ? 'Message reactions' : 'Emoji picker'} onClick={e => { if(e.target === e.currentTarget) onClose(); }}>
    <div className="modal emoji-modal"><div className="modal-head"><h2>{reaction ? 'React to message' : 'Emojis'}</h2><button className="modal-close" onClick={onClose} aria-label="Close emojis"><X size={20} /></button></div>
      <p className="emoji-hint">Hold and drag a quick reaction to change its order. Double-tap a message uses number 1.</p>
      <div className={`quick-emojis ${dragging ? 'dragging' : ''}`}>
        {order.map((emoji, index) => <button type="button" key={emoji} data-emoji-position={index} aria-label={`${emoji}, reaction ${index+1}. Use arrow keys to reorder.`}
          onContextMenu={e => e.preventDefault()}
          onPointerDown={e => { moved.current = false; e.currentTarget.setPointerCapture(e.pointerId); timer.current = setTimeout(() => { drag.current = index; moved.current = true; setDragging(true); }, 400); }}
          onPointerMove={e => { if (drag.current === null) return; const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-emoji-position]'); const to = Number(target?.getAttribute('data-emoji-position')); if (!target || to === drag.current) return; const next = [...order]; const [item] = next.splice(drag.current,1); next.splice(to,0,item); drag.current = to; onOrder(next); }}
          onPointerUp={stop} onPointerCancel={stop}
          onKeyDown={e => { if(e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const to = Math.max(0,Math.min(order.length-1,index+(e.key==='ArrowLeft'?-1:1))); const next=[...order]; [next[index],next[to]]=[next[to],next[index]]; onOrder(next); }}
          onClick={() => { if (!moved.current) onChoose(emoji); }}><span>{emoji}</span><small>{index+1}</small></button>)}
      </div>
      <Suspense fallback={<p>Loading all emojis…</p>}><Picker emojiStyle="google" lazyLoadEmojis width="100%" height={360} onEmojiClick={data => { if (!order.includes(data.emoji)) onOrder([...order.slice(0,7),data.emoji]); onChoose(data.emoji); }} previewConfig={{ showPreview: false }} /></Suspense>
    </div>
  </div>;
}
