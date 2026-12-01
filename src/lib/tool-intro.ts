/**
 * What a tool page shows above the tool and what it moves below it (UX pass, 2 Dec 2026). A long lede pushed the tool a
 * screen or two down on a phone, so a page without its own short `intro` opens with the lede's first sentence and shows the
 * full lede right after the tool. Short ledes stay as they are. The lede is still the description for search engines.
 */
export const LONG_LEAD = 180;

export function splitLead(lead: string, intro?: string, leadBelow?: boolean): { top: string; below: string | null } {
  if (intro) return { top: intro, below: leadBelow ? lead : null };
  if (lead.length <= LONG_LEAD) return { top: lead, below: null };
  const first = lead.match(/^.+?[.!?](?=\s|$)/)?.[0];
  if (!first || first.length >= lead.length - 1) return { top: lead, below: null };
  return { top: first, below: lead };
}
