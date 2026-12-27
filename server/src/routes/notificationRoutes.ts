import { assignedTasks } from "../services/assignments";
import { meetingAlert } from "../services/schedule";
import { Router } from "express";
import { model, Schema } from "mongoose";
import { Meeting } from "../models/Meeting";
import { requireAuth } from "../middleware/requireAuth";
import { emptyState, inbox, localDate, parseCommand, reconcile, type State } from "../services/reminders";
import { isDeepStrictEqual } from "node:util";

// One document per account. The unique _id also protects concurrent first visits.
const Mailbox = model<{_id:string; revision:number; state:State}>("ReminderInbox", new Schema({
  _id: String, revision: Number, state: Schema.Types.Mixed,
}, {versionKey:false}));

export const notificationRouter = Router();
notificationRouter.use(requireAuth);
notificationRouter.post("/", async (req,res) => {
  res.set("Cache-Control","no-store");
  const owner = String(res.locals.user.id);
  const today = localDate(req.body?.zone);
  const command = parseCommand(req.body ?? {});
  if (!today || !command) return res.status(400).json({message:"Invalid notification request."});

  for (let attempt=0; attempt<3; attempt++) {
    const saved = await Mailbox.findById(owner).lean();
    const revision = saved?.revision ?? 0;
    if (command.action !== "sync" && req.body.revision !== revision)
      return res.status(409).json({message:"Notifications changed. Refresh and try again."});
    const meetings = await Meeting.find({owner,"actions.0":{$exists:true}})
      .select("title actions.id actions.task actions.owner actions.due actions.status").lean();
    const owned = meetings.flatMap(m=>m.actions.map(a=>({
      meetingId:String(m._id),title:m.title,id:a.id ?? "",task:a.task ?? "",
      owner:a.owner ?? "",due:a.due ?? "",status:a.status ?? "",
    })));
    const assigned=await assignedTasks(owner);
    const self=new Set(assigned.filter(t=>t.own).map(t=>t.meetingId+"/"+t.id));
    const tasks=[...owned.filter(t=>!self.has(t.meetingId+"/"+t.id)),...assigned];
    const now=Date.now();
    const scheduled=await Meeting.find({owner,remindMinutes:{$gt:0},date:{
      $gte:localDate("Africa/Lagos",new Date(now)), $lte:localDate("Africa/Lagos",new Date(now+86400000)),
    }}).select("title date startTime endTime remindMinutes").lean();
    for(const meeting of scheduled){
      const alert=meetingAlert(meeting,now);
      if(alert) tasks.push(alert);
    }
    const before = saved?.state ?? emptyState();
    const state = reconcile(before,tasks,today,command);
    if (isDeepStrictEqual(before,state)) return res.json({...inbox(state),revision});
    try {
      const result = await Mailbox.updateOne({_id:owner,revision},
        {$set:{state},$inc:{revision:1}},{upsert:!saved});
      if (result.matchedCount || result.upsertedCount)
        return res.json({...inbox(state),revision:revision+1});
    } catch (err) {
      if ((err as {code?:number}).code !== 11000) throw err;
    }
  }
  return res.status(409).json({message:"Refresh your reminders and try again."});
});
