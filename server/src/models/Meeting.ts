import { Schema, model } from "mongoose";

const audioSchema = new Schema(
  {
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

    audio: {
      type: audioSchema,
      default: null,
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