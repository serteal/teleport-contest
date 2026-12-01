// src/objects.c: rows after objects[NUM_OBJECTS - 1] for the object types extension modules add.

export default {
  file: "src/objects.c",
  patches: [
    {
      why: "An extension module's object types are rows of objects[] numbered from NUM_OBJECTS, drawn as the type they are like.",
      edits: [
        {
          find: "struct objdescr obj_descr[SIZE(obj_descr_init)];\nstruct objclass objects[SIZE(obj_init)];\n",
          replace: "struct objdescr obj_descr[SIZE(obj_descr_init) + EXT_MAX_OBJECTS];\nstruct objclass objects[SIZE(obj_init) + EXT_MAX_OBJECTS];\nshort ext_like_otyp[EXT_MAX_OBJECTS]; /* each one's `like` type */\nint ext_num_objects; /* how many there are */\n\n/* the type an object type is like (drawn as: display.h glyph_otyp) */\nint\next_otyp_like(int otyp)\n{\n    return otyp >= NUM_OBJECTS ? ext_like_otyp[otyp - NUM_OBJECTS] : otyp;\n}\n\n/* a module object type like a large box or a chest (Is_box, Is_container) */\nboolean\next_is_box(int otyp)\n{\n    return otyp >= NUM_OBJECTS && (ext_otyp_like(otyp) == LARGE_BOX\n                                   || ext_otyp_like(otyp) == CHEST);\n}\n",
        },
      ],
    },
  ],
};
