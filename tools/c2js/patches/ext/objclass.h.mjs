// include/objclass.h: objects[] and obj_descr[] have rows for extension object types.

export default {
  file: "include/objclass.h",
  patches: [
    {
      why: "An extension module's object types are rows of objects[] numbered from NUM_OBJECTS (src/objects.c).",
      edits: [
        {
          find: "extern NEARDATA struct objclass objects[NUM_OBJECTS + 1];\nextern NEARDATA struct objdescr obj_descr[NUM_OBJECTS + 1];\n",
          replace: "extern NEARDATA struct objclass objects[NUM_OBJECTS + 1 + EXT_MAX_OBJECTS];\nextern NEARDATA struct objdescr obj_descr[NUM_OBJECTS + 1 + EXT_MAX_OBJECTS];\n",
        },
      ],
    },
  ],
};
