export type Task = { task:string; owner:string; deadline:string };
export function suggestions(minutes:string) {
  const tasks:Task[] = [];
  let current:Task | undefined;
  for (const line of minutes.split(/\r?\n/)) {
    const text = line.replace(/[*_#]/g,"").replace(/^\s*(?:[-•–]|\d+[.)])?\s*/,"");
    const match = text.match(/^(task|tâche|tarea|tarefa|aufgabe|owner|responsable|responsável|verantwortlich(?:e[rn]?)?|zuständig|deadline|échéance|date limite|fecha límite|plazo|prazo|frist|fälligkeitsdatum)\s*:\s*(.*)$/i);
    if (!match) continue;
    const [,key,value] = match;
    if (/^(task|tâche|tarea|tarefa|aufgabe)$/i.test(key)) {
      current = undefined;
      if (!value.trim() || value.length > 500 || /^(none|not specified|n\/a|no action items)\.?$/i.test(value.trim())) continue;
      current = {task:value.trim(),owner:"",deadline:""};
      tasks.push(current);
    } else if (current && value.length <= 100) {
      if (/^(owner|respons|verantwort|zuständig)/i.test(key)) current.owner=value.trim();
      else current.deadline=value.trim();
    }
  }
  return tasks;
}
