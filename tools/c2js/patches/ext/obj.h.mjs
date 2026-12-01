// include/obj.h: a module box type is a box and a container.

export default {
  file: "include/obj.h",
  patches: [
    {
      why: "A module object type like a large box or a chest is a box and a container (Is_box, Is_container).",
      edits: [
        { find: "#define Is_container(o) ((o)->otyp >= LARGE_BOX && (o)->otyp <= BAG_OF_TRICKS)\n#define Is_box(o) ((o)->otyp == LARGE_BOX || (o)->otyp == CHEST)\n", replace: "#define Is_container(o) \\\n    (((o)->otyp >= LARGE_BOX && (o)->otyp <= BAG_OF_TRICKS) || ext_is_box((o)->otyp))\n#define Is_box(o) \\\n    ((o)->otyp == LARGE_BOX || (o)->otyp == CHEST || ext_is_box((o)->otyp))\n" }
      ],
    },
  ],
};
