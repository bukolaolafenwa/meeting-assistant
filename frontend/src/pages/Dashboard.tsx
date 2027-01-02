import {MeetingTrash} from "../components/MeetingTrash"
import {GoogleCalendar} from "../components/GoogleCalendar"
import {InvitationInbox} from "../components/Invitations"
import Workspaces from "../components/Workspaces";
import {SharedList, SharedMeeting} from "../components/Sharing";
import MeetingAnalytics from "../components/MeetingAnalytics";
import GlobalSearch from "../components/GlobalSearch";
import {initialSearch,type Passage,type SearchState} from "../globalSearch";
import UsageDashboard from "../components/UsageDashboard";
import MeetingQuestions from "../components/MeetingQuestions";
import MeetingCalendar from "../components/MeetingCalendar";
import ActionDashboard from "../components/ActionDashboard";
import RecordingMigration from "../components/RecordingMigration";
import { useState } from "react";
import MeetingForm from "../components/MeetingForm";
import MeetingCard from "../components/MeetingCard";
import type { Meeting, MeetingDraft } from "../types/meeting";

type DashboardProps = {
  trashNotice:string;
  onTrashChanged:(notice:string)=>void;
  meetings: Meeting[];
  onCreateMeeting: (
    meeting: MeetingDraft,
  ) => Promise<void>;
  search:SearchState;
  setSearch:(state:SearchState)=>void;
  onOpenMeeting: (id: string,jump?:Passage) => void;
};

function Dashboard({
  trashNotice,onTrashChanged,
  search,setSearch,
  meetings,
  onCreateMeeting,
  onOpenMeeting,
}: DashboardProps) {
  const [workspace,setWorkspace]=useState("");
  const [sharedId,setSharedId]=useState("");
  const [defaultDate,setDefaultDate]=useState("");
  const [created,setCreated]=useState("");
  const [showForm, setShowForm] = useState(false);
  async function handleCreateMeeting(
    meeting: MeetingDraft,
  ): Promise<void> {
    await onCreateMeeting(meeting);
    setCreated((meeting.count && meeting.count>1 ? "Created "+meeting.count+" meetings" : "Created one meeting")+
      " for “"+meeting.title+"” starting "+meeting.date+".");
    setDefaultDate("");
    setShowForm(false);
    setSearch(initialSearch);
  }

  function openMeeting(id:string) {
    if (!showForm || window.confirm("Leave the form and discard the unsaved meeting?")) onOpenMeeting(id);
  }

  if(sharedId) return <SharedMeeting key={sharedId} id={sharedId} workspace={workspace||undefined} onBack={()=>setSharedId("")}/>;
  return (
    <>
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold text-indigo-600">
            Meeting Assistant
          </p>

          <h1 className="mt-2 text-3xl font-bold text-slate-900">
            Your meetings
          </h1>

          <p className="mt-2 text-slate-600">
            Keep your discussions, decisions, and minutes together.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {setCreated("");setDefaultDate("");setShowForm(true);}}
          hidden={showForm}
          aria-expanded={showForm}
          aria-controls="meeting-form"
          className="cursor-pointer rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700"
        >
          + Create meeting
        </button>
      </header>
      {!showForm && trashNotice && <p role="status" className="mt-4 break-words text-emerald-800">{trashNotice}</p>}
      {!showForm && <MeetingTrash onChanged={onTrashChanged}/>}
      {!showForm && <GoogleCalendar/>}
      {!showForm && <InvitationInbox/>}
      {!showForm && <Workspaces meetings={meetings} selected={workspace} select={setWorkspace}
        open={(id,owned)=>{if(owned) openMeeting(id);else setSharedId(id);window.scrollTo(0,0)}}/>}
      {!showForm && <SharedList onOpen={id=>{setWorkspace("");setSharedId(id);window.scrollTo(0,0)}}/>}
      {!showForm && <GlobalSearch state={search} setState={setSearch} ids={new Set(meetings.map(m=>m.id))} onOpen={onOpenMeeting}/>}
      {created && <p role="status" className="mt-3 break-words text-emerald-800">{created}</p>}
      {showForm ? (
        <MeetingForm defaultDate={defaultDate} onCreateMeeting={handleCreateMeeting}
          onCancel={()=>{setShowForm(false);setDefaultDate("");}}/>
      ) : (
        <MeetingCalendar meetings={meetings} onOpen={onOpenMeeting} onSchedule={day=>{
          setCreated("");setDefaultDate(day);setShowForm(true);
          requestAnimationFrame(()=>document.getElementById("title")?.focus());
        }}/>
      )}
      {!showForm && meetings.length>0 && <MeetingQuestions meetings={meetings} onOpen={openMeeting}/>}
      {!showForm && <MeetingAnalytics onOpen={openMeeting}/>}
      {!showForm && <UsageDashboard/>}
      <ActionDashboard onOpenMeeting={openMeeting} schedule={meetings}/>
      <RecordingMigration />

      <section aria-label="Meeting list" className="mt-8">
        <h2 className="mb-4 text-xl font-bold">All meetings ({meetings.length})</h2>
        {meetings.length === 0 ? (
          <p className="text-slate-600">Click “Create meeting” to add your first meeting.</p>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {meetings.map((meeting) => (
              <MeetingCard
                key={meeting.id}
                onTrashChanged={showForm?undefined:onTrashChanged}
                meeting={meeting}
                onOpenMeeting={openMeeting}
              />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

export default Dashboard;