// src/sounds.c: the chat hook.

export default {
  file: "src/sounds.c",
  patches: [
    {
      why: "chat: #chat with a monster may be answered by an extension module (one turn).",
      edits: [
        { find: "        return ECMD_OK;\n    }\n    return domonnoise(mtmp);\n}\n", replace: "        return ECMD_OK;\n    }\n    if (ext_chat(mtmp)) /* extension hook chat (API.md §3), js/ext/host.js; 1: a listener answered (one turn) */\n        return ECMD_TIME;\n    return domonnoise(mtmp);\n}\n" }
      ],
    },
  ],
};
