type Passage = { start:number; end:number; text:string; speaker?:string };

// A partial correction, cleared label or new transcript isn't a group rename.
export function renamedGroups(before: Passage[], after: Passage[]) {
  const changes = new Map<string,string>();
  const ignored = new Set<string>();
  if (before.length !== after.length) return changes;
  for (const [index, row] of before.entries()) {
    const next = after[index];
    if (row.start !== next.start || row.end !== next.end || row.text !== next.text)
      return new Map<string,string>();
    const from = row.speaker?.trim();
    const to = next.speaker?.trim();
    if (!from) continue;
    if (!to || from === to || (changes.has(from) && changes.get(from) !== to))
      ignored.add(from);
    else changes.set(from,to);
  }
  for (const name of ignored) changes.delete(name);
  return changes;
}

export function updateOwners<T extends {owner:string;assignee?:string;linked?:boolean}>(items:T[], changes:Map<string,string>) {
  return items.map(item=>{
    if(item.assignee||item.linked)return item;
    const owner = changes.get(item.owner.trim());
    return owner ? {...item,owner} : item;
  });
}
