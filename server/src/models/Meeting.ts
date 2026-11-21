import { Schema, model } from "mongoose";

const meetingSchema = new Schema(
  {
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

export const Meeting = model("Meeting", meetingSchema);