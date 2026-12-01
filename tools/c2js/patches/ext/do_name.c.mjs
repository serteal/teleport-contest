// src/do_name.c: a module artifact declared identified is identified when it is made.

export default {
  file: "src/do_name.c",
  patches: [
    {
      why: "An object becoming a module artifact declared identified: true is fully identified, all but its curse status.",
      edits: [
        { find: "    if (lth)\n        artifact_exists(obj, name, TRUE, oflgs);\n", replace: "    if (lth)\n        artifact_exists(obj, name, TRUE, oflgs);\n    ext_artifact_made(obj); /* content.artifacts identified (API.md §2), js/ext/host.js: such an artifact is identified but its curse status; no answer */\n" }
      ],
    },
  ],
};
