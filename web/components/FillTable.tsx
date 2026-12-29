'use client';
import { useEffect, useRef, useState } from 'react';
import { lessonState, touch, update, useProgress } from '../lib/progress';

export default function FillTable({ lessonId, introHtml, answerHtml }: { lessonId: string; introHtml: string; answerHtml: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const p = useProgress();
  const blanks = lessonState(p, lessonId).blanks ?? [];
  const [show, setShow] = useState(false);
  useEffect(() => {
    const inputs = Array.from(ref.current?.querySelectorAll<HTMLInputElement>('input.blank') ?? []);
    inputs.forEach((el, i) => {
      if (document.activeElement !== el) el.value = blanks[i] ?? '';
      el.oninput = () => update((q) => { const l = touch(q, lessonId); const b = [...(l.blanks ?? [])]; b[i] = el.value; l.blanks = b; });
    });
  }, [blanks, lessonId]);
  return (
    <div className="mt-6 card p-4 sm:p-6">
      <p className="chip bg-lime text-ink border-2 border-ink">Fill in first</p>
      <div ref={ref} className="prose mt-2" dangerouslySetInnerHTML={{ __html: introHtml }} />
      {answerHtml && (
        <div className="mt-3">
          <button className="btn btn-light text-sm" onClick={() => setShow(!show)}>{show ? 'Hide the filled table' : 'Compare with the filled table'}</button>
          {show && <div className="prose mt-3" dangerouslySetInnerHTML={{ __html: answerHtml }} />}
        </div>
      )}
    </div>
  );
}
