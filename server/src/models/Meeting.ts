import { Schema, model } from "mongoose";

const audioSchema = new Schema(
  {
    gridId: String,
    durationSeconds: Number,
    savedAt: Date,
    filename: {
      type: String,
      required: true,
    },
    originalName: {
      type: String,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    size: {
      type: Number,
      required: true,
    },
  },
  { _id: false },
);

const meetingSchema = new Schema(
  {
    trashedAt: {type:Date, select:false},
    inviteVersion: {type:Number, default:0, select:false},
    invitations: {type:[new Schema({
      key:{type:String,required:true},
      account:{type:String,required:true},
      answer:{type:String,enum:["Pending","Accepted","Tentative","Declined"],required:true},
      slot:{type:String,required:true},
      attempt:{type:Number,required:true},
      delivery:{type:String,required:true},
    },{_id:false})],default:undefined,select:false},
    sharingVersion: { type: Number, default: 0 },
    members: { type: [new Schema({
      account: {type:Schema.Types.ObjectId, ref:"User", required:true},
      role: {type:String, enum:["Viewer","Editor"], required:true},
      audioRevision: {type:Number,default:-1},
    },{_id:false})], default:[] },
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    date: {
      type: String,
      required: true,
    },

    startTime: { type: String, default: "" },
    endTime: { type: String, default: "" },
    remindMinutes: { type: Number, default: 0 },
    scheduleVersion: { type: Number, default: 0 },

    attendees: {
      type: String,
      default: "",
      maxlength: 5000,
    },

    agenda: {
      type: String,
      default: "",
      maxlength: 10000,
    },

    audio: {
      type: audioSchema,
      default: null,
    },

    actionVersion: { type: Number, default: 0 },
    actions: {
      type: [new Schema({ id: String, task: String, owner: String, deadline: String,
        due: String, manualCreatedOn: String, status: String, assignee: String, assignmentId: String }, { _id: false, id: false })],
      default: [],
    },
    transcriptVersion: { type: Number, default: 0 },
    minutesVersion: { type: Number, default: 0 },
    recapVersion: { type: Number, default: 0 },
    cleanupPending: { type: Boolean, default: false },
    audioHistory: {
      type: [new Schema({
        revision: { type: Number, required: true },
        audio: { type: audioSchema, required: true },
      }, { _id:false })],
      default: [],
    },
    recordingRevision: { type: Number, default: 0 },
    transcriptRevision: { type: Number, default: 0 },
    minutesRevision: { type: Number, default: 0 },
    recapRevision: { type: Number, default: 0 },
    segments: {
      type: [new Schema({ start: Number, end: Number, text: String, cleaned: String, speaker: String, bookmarked: Boolean }, { _id: false })],
      default: [],
    },
    transcript: {
      type: String,
      default: "",
      maxlength: 100000,
    },

    minutes: {
  type: String,
  default: "",
  maxlength: 100000,
},

minutesSourceTranscript: {
  type: String,
  default: "",
  maxlength: 100000,
},

minutesLanguage: {
  type: String,
  enum: ["English", "French", "Spanish", "Portuguese", "German"],
  default: "English",
},

minutesReviewedVersion: {
  type: String,
  default: "",
},

recapText: {
  type: String,
  default: "",
  maxlength: 100000,
},

recapSourceMinutes: {
  type: String,
  default: "",
  maxlength: 100000,
},

recapLanguage: {
  type: String,
  enum: ["English", "French", "Spanish", "Portuguese", "German"],
  default: "English",
},
  },
  { timestamps: true },
);

// Legacy records have no trashedAt field. A null match covers both cases.
// Only internal Trash and calendar queries explicitly select another state.
meetingSchema.pre(["find","findOne","findOneAndUpdate","updateOne","updateMany","countDocuments","distinct"],function(){
  if(!Object.prototype.hasOwnProperty.call(this.getFilter(),"trashedAt"))this.where({trashedAt:null})
})
meetingSchema.index({owner:1,trashedAt:-1})
meetingSchema.index({"actions.assignee":1},{sparse:true});
meetingSchema.index({"members.account":1,date:-1});
meetingSchema.index({"invitations.account":1,date:-1});
export const Meeting = model("Meeting", meetingSchema);