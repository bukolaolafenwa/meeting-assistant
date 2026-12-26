export type Recording = {
  id: string; title: string; revision: number; originalName: string; size: number;
};
type Entry = Omit<Recording,"id"|"title"> & { storage: string };
type Session = { api: string; signal: AbortSignal; progress: (message:string)=>void };
const history = (id:string) => "/api/audio/" + encodeURIComponent(id) + "/history";

async function request(session: Session, path: string, method = "GET") {
  const response = await fetch(session.api + path, {
    method, credentials: "include", cache: "no-store", signal: session.signal,
  });
  if (response.status===401) throw Error("Sign in again, then scan again.");
  if (!response.ok) throw Error("Request failed ("+response.status+"). Check the server and available storage.");
  return response;
}

export async function scan(session: Session) {
  const {meetings} = await (await request(session,"/api/meetings")).json();
  if (!Array.isArray(meetings)) throw Error("Could not read meetings.");
  const local: Recording[] = [];
  let cloud = 0;
  for (const [i,meeting] of meetings.entries()) {
    session.progress("Checking meeting "+(i+1)+" of "+meetings.length);
    const result = await (await request(session,history(meeting.id))).json();
    if (result.mode!=="gridfs") throw Error("Enable AUDIO_STORAGE=gridfs and restart the server.");
    if (!Array.isArray(result.entries)) throw Error("Recording history unavailable.");
    for (const row of result.entries as Entry[]) {
      if (row.storage==="gridfs") { cloud++; continue; }
      if (row.storage!=="local" || !Number.isSafeInteger(row.revision) || row.revision<0 ||
          !Number.isSafeInteger(row.size) || row.size<=0) throw Error("Invalid recording metadata.");
      local.push({id:meeting.id,title:meeting.title,revision:row.revision,originalName:row.originalName,size:row.size});
    }
  }
  return {local,cloud};
}

// Reuse the owner-checked endpoint. Never start a second copy before the first finishes.
export async function migrate(session: Session, rows: Recording[], stopped:()=>boolean,
  complete:(row:Recording)=>void) {
  for (const [i,row] of rows.entries()) {
    if (stopped() || session.signal.aborted) return;
    session.progress("Copying "+(i+1)+" of "+rows.length+" · "+row.title);
    const base=history(row.id);
    const response=await request(session,base+"/"+row.revision+"/copy","POST");
    if (response.status!==204) throw Error("Unexpected copy response.");
    const after=await (await request(session,base)).json();
    if (!after.entries?.some((e:Entry)=>e.revision===row.revision && e.storage==="gridfs" &&
      e.size===row.size && e.originalName===row.originalName)) throw Error("Storage change could not be confirmed.");
    complete(row);
  }
}
