'use client'

import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'

/** `askPrice(message)` shows the modal and resolves true for "Yes, save it";
 *  a null message resolves true at once. Render `priceModal` in the screen. */
export function usePriceCheck() {
  const [pending, setPending] = useState<{ message: string; resolve: (save: boolean) => void } | null>(null)
  const askPrice = (message: string | null): Promise<boolean> =>
    message ? new Promise((resolve) => setPending({ message, resolve })) : Promise.resolve(true)
  const answer = (save: boolean) => {
    pending?.resolve(save)
    setPending(null)
  }
  const priceModal = (
    <PriceCheckModal message={pending?.message ?? null} onFix={() => answer(false)} onSave={() => answer(true)} />
  )
  return { askPrice, priceModal }
}

/**
 * Shown before saving a price that works out to a wildly wrong $/acre
 * (src/lib/priceWarning.ts — owner 12/9, the Wiens typo). A warning, never a
 * block: "Fix the price" (default) goes back to the form, "Yes, save it"
 * saves as typed.
 *
 * Buttons are solid fills (owner rule): pink + black text = primary,
 * gray #E4E4E7 + black text = secondary.
 */
export default function PriceCheckModal({
  message,
  onFix,
  onSave,
}: {
  /** The plain warning — null hides the modal. */
  message: string | null
  onFix: () => void
  onSave: () => void
}) {
  if (!message) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onFix}
    >
      <div
        className="bg-gg-gray-900 border border-gg-gray-700 rounded-lg max-w-lg w-full p-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Check the price"
      >
        <div className="flex items-center gap-2 mb-3">
          <AlertTriangle className="text-yellow-400" size={22} />
          <h3 className="text-lg font-bold text-white">Check the price</h3>
        </div>
        <p className="text-sm text-gg-gray-300 mb-5">{message}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onSave}
            className="px-4 py-2 rounded text-sm font-semibold bg-[#E4E4E7] text-black hover:bg-[#d4d4d8]"
          >
            Yes, save it
          </button>
          <button
            type="button"
            onClick={onFix}
            autoFocus
            className="px-4 py-2 rounded text-sm font-semibold bg-[#F58CDE] text-black hover:bg-[#f7a3e5]"
          >
            Fix the price
          </button>
        </div>
      </div>
    </div>
  )
}
