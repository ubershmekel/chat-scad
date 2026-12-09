// 3DBenchy-style calibration tug in OpenSCAD (2021.01 or later; a full render
// takes about a minute there).
//
// Rebuilt from measurements of the original 3DBenchy by Creative Tools, which
// is in the public domain (CC0) since 2025. Units are millimetres. The bow
// points to +X, the keel sits on Z = 0.
//
// Every dimension on the 3dbenchy.com calibration sheet is reproduced and
// marked "spec" below; other values were measured from the original model.

/* [Underside text] */
bottom_text = "CT3D.xyz";
// Largest letter size; long text is shrunk to fit the flat bottom.
bottom_text_size = 5.8;   // [3:0.1:8]
bottom_text_depth = 0.3;  // [0.1:0.05:1]

/* [Stern name plate] */
stern_text = "#3DBenchy";
// Largest letter size; long text is shrunk to fit the plate.
stern_text_size = 1.75;   // [1:0.05:2.2]

/* [General] */
font = "Liberation Sans:style=Bold";
// Uniform scale. Calibration dimensions only hold at 1.
model_scale = 1;          // [0.25:0.05:4]
// Facets on round parts.
quality = 64;             // [24:8:128]

/* [Hidden] */
$fn = quality;
eps = 0.01;

// ---------------------------------------------------------------------------
// Dimensions
// ---------------------------------------------------------------------------

// Hull ---------------------------------------------------------------------
deck_z = 8.5;               // main deck surface
hull_wall = 2.0;            // bulwark thickness
gunwale_proud = 0.5;        // rub-rail band standing out from the hull
gunwale_height = 2.0;       // band height below the sheer

// Hull waterlines: [z, half outline from transom corner to stem as [x, y]].
// Rows above 11 mm only cover the part of the hull that rises that high.
hull_waterlines = [
  [ 0.0, [[-25,5.3], [-24.4,6.2], [-24,6.5], [-23.4,6.6], [0.2,8], [3,7.9], [4.6,7.5],
          [6.2,7], [7.8,6.3], [9.4,5.3], [11,4], [12.2,2.7], [13.6,0.7], [13.8,0]]],
  [ 3.0, [[-26.4,6.8], [-25.8,7.8], [-25.4,8], [-24.8,8.2], [-0.4,10.1], [1.6,10.2], [3.8,9.9],
          [5.8,9.5], [8,8.8], [10.2,7.7], [12,6.5], [13.6,5.2], [15.4,3.4], [17,1.1], [17.5,0]]],
  [ 6.0, [[-27.7,8.3], [-27,9.2], [-26.2,9.6], [-1,12.1], [2,12.1], [4.6,11.8], [7.2,11.3],
          [9.4,10.5], [12,9.3], [14.2,7.9], [16.4,6.1], [18.4,4.1], [20.4,1.3], [20.9,0]]],
  [ 8.5, [[-28.6,9.2], [-27.9,10.2], [-27.5,10.5], [-26.9,10.6], [-0.9,13.4], [2.3,13.5], [5.7,13.1],
          [8.7,12.4], [11.3,11.4], [14.3,9.9], [16.5,8.4], [18.9,6.4], [20.7,4.4], [22.9,1.4], [23.5,0]]],
  [11.0, [[-28.68,9.1], [-28.5,10.1], [-27.9,10.5], [-27.3,10.7], [-17.1,11.9], [-1.3,14.4], [2.5,14.5],
          [5.9,14.2], [8.9,13.5], [11.7,12.6], [14.7,11.2], [17.1,9.7], [19.7,7.6], [22.1,5.3], [24.5,2.1], [25.6,0]]],
  [13.0, [[-4,14.1], [-2,14.4], [0.5,14.6], [4.9,15.04], [9.7,14], [13.3,12.7], [16.3,11.2],
          [18.7,9.7], [21.7,7.2], [23.7,5.1], [25.9,2.2], [26.9,0]]],
  [16.0, [[2,14.65], [4,14.92], [8,15.04], [11.7,14.1], [14.9,12.9], [17.7,11.5], [20.3,9.7],
          [23.1,7.4], [25.5,4.8], [27.9,1.4], [28.4,0]]],
  [19.0, [[4.5,15.04], [9.7,14.92], [13.9,13.7], [16.9,12.4], [19.3,11.1], [21.7,9.4], [23,8.33],
          [25,6.25], [27,4.1], [28,2.8], [29,1.2], [29.4,0]]],
  [22.0, [[7.5,15.04], [9.5,14.92], [12.5,14.1], [16.7,12.6], [20,10.9], [23,8.75], [25,6.8],
          [27,4.8], [28,3.6], [29,2.25], [30,0.5], [30.1,0]]],
  [25.0, [[15,13.2], [18,11.85], [20,10.85], [23,8.9], [25,6.9], [27,4.9], [28,3.85],
          [29,2.6], [30,1.15], [30.32,0]]],
  [27.3, [[23,8.9], [25,6.9], [27,4.8], [28,3.75], [29,2.55], [30,1.25], [30.31,0]]],
];

// Side profiles as [x, z]: top edge of the gunwale, and the deck on the centre line.
sheer_line = [[-31,10.8], [-22,10.65], [-14,11.04], [-5,12.24], [0,13.26], [4,14.26],
              [5,14.78], [5.5,15.42], [9,20.37], [10,21.28], [12,21.89], [30.3,27.35], [32,24]];
deck_line  = [[-31,deck_z], [6,deck_z], [10,14.16], [10.6,14.65], [11.5,14.93], [12,15.03], [32,21.03]];

// Bridge (wheelhouse) --------------------------------------------------------
bridge_top_z = 38;                 // walls end inside the roof
bridge_rear = [-7.0, 7.05];        // [x, half width] of the rear wall at deck level
bridge_front = [11.07, 8.05];      // [x, half width] of the front wall at deck level
bridge_lean = [1.6, 1.5, 4.0];     // rear, side and front walls, degrees from vertical
bridge_wall = 2.0;

door_width = 8.5;
door_x = 2.0;                      // door centre
door_arch_z = 27.4;                // centre of the arched top
door_frame_width = 1.25;
door_frame_proud = 0.5;

front_window = [10.5, 9.5];        // spec: width x height
front_window_z = 29.4;
front_window_frame = 1.5;
front_window_proud = 0.4;

rear_window_d = 9;                 // spec
rear_window_frame_d = 12;          // spec
rear_window_proud = 0.3;           // spec: flange depth
rear_window_z = 27.24;

console_x = 6.5;                   // rear face of the wheel console at deck level
console_top_z = 21.25;
console_lean = 4.5;

wheel_d = 10;
wheel_thickness = 0.75;
wheel_centre = [7.0, 0, 19.66];
wheel_hub_d = 2.0;                 // joins the wheel to the console

// Roof and chimney -----------------------------------------------------------
roof_size = [23, 19.72, 3.0];      // spec: 23.00 between front and rear faces
roof_slope = 5.5;                  // spec
roof_rear_edge = [-8.95, 38.11];   // [x, z] of the rear top edge
roof_edge_r = 0.8;

chimney_x = -4;
chimney_base_z = 37.5;             // starts inside the roof
chimney_top_z = 48;                // spec: overall height
chimney_d = 6.0;
chimney_cap_d = 7.0;               // spec
chimney_cap_z = 45.3;              // where the flared cap reaches full width
chimney_flare = 0.6;               // height of the flare under the cap
chimney_bore_d = 3.0;              // spec
chimney_bore_depth = 11.0;         // spec

// Cargo box ---------------------------------------------------------------
cargo_box_top_z = 15.5;                    // spec
cargo_box_base = [-17.54, -7.0, 5.54];     // [rear x, front x, half width] at deck level
cargo_box_top = [-18.0, -7.19, 6.0];       // spec: 10.81 x 12.00 outside
cargo_pocket = [7.0, 8.0, 9.0];            // spec: length x width x depth
cargo_pocket_x = -12.5;

// Small features -----------------------------------------------------------
rod_holder_base = [-26.0, 0, deck_z];
rod_holder_tilt = 16;              // leans toward the stern
rod_holder_d = 3.6;
rod_holder_height = 4.1;
rod_bore_d = 2.0;
rod_bore_depth = 7.9;

hawsepipe_centre = [25.51, 5.88, 20.6];
hawsepipe_aim = [42.7, -8.4];      // [azimuth from the bow, elevation], degrees
hawsepipe_d = 5.6;
hawsepipe_inner = 1.85;            // how far the pipe reaches in from its centre point
hawsepipe_bore_d = 4.0;            // spec
hawsepipe_proud = 0.3;             // spec: flange depth

name_plate = [14, 2.85];           // width x height on the transom
name_plate_z = 6.575;
name_plate_proud = 0.1;            // spec
name_plate_border = 0.25;

stern_hole_d = 2.0;                // small blind hole low in the transom
stern_hole_z = 1.6;
stern_hole_end_x = -20;

bottom_text_x = -6.6;
bottom_text_length = 35;           // room for text along the flat bottom

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Rounds a polyline by Chaikin corner cutting, keeping its end points.
function smooth(p, passes = 2) = passes == 0 ? p : smooth(concat(
  [p[0]],
  [for (i = [0 : len(p) - 2]) each [0.75 * p[i] + 0.25 * p[i + 1], 0.25 * p[i] + 0.75 * p[i + 1]]],
  [p[len(p) - 1]]), passes - 1);

// Closed outline from a half outline: down the port side, back up starboard.
function mirror_outline(half) =
  concat(half, [for (i = [len(half) - 2 : -1 : 0]) [half[i].x, -half[i].y]]);

// Region of a side profile above or below a line, or a strip under it.
function above(line, top = 60) = concat([[line[0].x, top]], line, [[line[len(line)-1].x, top]]);
function below(line, bottom = -1) = concat([[line[0].x, bottom]], line, [[line[len(line)-1].x, bottom]]);
function strip_below(line, h) = concat(line, [for (i = [len(line)-1 : -1 : 0]) line[i] - [0, h]]);

function rect(x0, x1, half_w) = [[x0, -half_w], [x1, -half_w], [x1, half_w], [x0, half_w]];

// Text size that keeps a string within `length`, assuming bold letters average
// 0.75 of the size in width. Very wide letters (W, M) can still run over.
function fit_text_size(string, size, length) = min(size, length / (0.75 * max(1, len(string))));

// A 2D shape drawn in the XZ plane, extruded across the boat along Y.
module side_extrude(width = 40) {
  rotate([90, 0, 0]) linear_extrude(width, center = true) children();
}

// A thin horizontal slice of an outline at height z.
module slab(z, outline, grow = 0) {
  translate([0, 0, z]) linear_extrude(eps) offset(r = grow) polygon(outline);
}

// Points the +Z axis along [azimuth, elevation].
module aim(angles) {
  rotate([0, 90 - angles[1], angles[0]]) children();
}

module rounded_box(size, r) {
  hull() for (x = [r, size.x - r], y = [r, size.y - r], z = [r, size.z - r])
    translate([x, y, z]) sphere(r, $fn = 24);
}

// ---------------------------------------------------------------------------
// Hull
// ---------------------------------------------------------------------------

// The hull lofted through its waterlines, optionally grown or shrunk.
module hull_solid(grow = 0) {
  for (i = [0 : len(hull_waterlines) - 2]) {
    lower = hull_waterlines[i];
    upper = hull_waterlines[i + 1];
    hull() {
      slab(lower[0], mirror_outline(smooth(lower[1])), grow);
      slab(upper[0], mirror_outline(smooth(upper[1])), grow);
    }
  }
}

module hull_shell() {
  difference() {
    union() {
      intersection() {
        hull_solid();
        side_extrude() polygon(below(sheer_line));
      }
      intersection() {
        hull_solid(gunwale_proud);
        side_extrude() polygon(strip_below(sheer_line, gunwale_height));
      }
    }
    // Open the deck, leaving the bulwarks.
    intersection() {
      hull_solid(-hull_wall);
      side_extrude() polygon(above(deck_line));
    }
  }
}

// ---------------------------------------------------------------------------
// Bridge
// ---------------------------------------------------------------------------

// Plan outline of the bridge at height z, with each wall's lean applied.
function bridge_outline(z) =
  let(h = z - deck_z,
      rear_x = bridge_rear.x - h * tan(bridge_lean[0]),
      front_x = bridge_front.x + h * tan(bridge_lean[2]),
      spread = h * tan(bridge_lean[1]))
  [[rear_x, -(bridge_rear.y + spread)], [front_x, -(bridge_front.y + spread)],
   [front_x, bridge_front.y + spread], [rear_x, bridge_rear.y + spread]];

module bridge_volume(z0 = deck_z, z1 = bridge_top_z, grow = 0) {
  hull() {
    translate([0, 0, z0]) linear_extrude(eps) offset(delta = grow) polygon(bridge_outline(z0));
    translate([0, 0, z1]) linear_extrude(eps) offset(delta = grow) polygon(bridge_outline(z1));
  }
}

module bridge_interior() {
  bridge_volume(deck_z - 1, bridge_top_z + 1, -bridge_wall);
}

// Keeps the part of its children that lies on the walls, standing `proud` off them.
module on_bridge_walls(proud) {
  difference() {
    intersection() {
      bridge_volume(grow = proud);
      children();
    }
    bridge_interior();
  }
}

module door_2d() {
  translate([door_x - door_width / 2, deck_z - 1]) square([door_width, door_arch_z - deck_z + 1]);
  translate([door_x, door_arch_z]) circle(d = door_width);
}

// Window cutters run from inside the bridge out past their wall.
module front_window_box(grow = 0) {
  size = [15, front_window.x + 2 * grow, front_window.y + 2 * grow];
  translate([5, -size.y / 2, front_window_z - size.z / 2]) cube(size);
}

module rear_window_disc(d) {
  translate([-15, 0, rear_window_z]) rotate([0, 90, 0]) cylinder(d = d, h = 15);
}

module console() {
  rise = console_top_z - deck_z;
  intersection() {
    bridge_interior();
    side_extrude() polygon([[console_x, deck_z - 1], [console_x + rise * tan(console_lean), console_top_z],
                            [30, console_top_z], [30, deck_z - 1]]);
  }
}

module wheel() {
  translate(wheel_centre) rotate([0, 90 + console_lean, 0]) {
    cylinder(d = wheel_d, h = wheel_thickness, center = true);
    cylinder(d = wheel_hub_d, h = 1.5);
  }
}

module bridge() {
  difference() {
    union() {
      bridge_volume();
      on_bridge_walls(door_frame_proud) side_extrude() difference() {
        offset(r = door_frame_width) door_2d();
        door_2d();
      }
      on_bridge_walls(front_window_proud) front_window_box(front_window_frame);
      on_bridge_walls(rear_window_proud) rear_window_disc(rear_window_frame_d);
    }
    bridge_interior();
    side_extrude() door_2d();
    front_window_box();
    rear_window_disc(rear_window_d);
  }
  console();
  wheel();
}

// ---------------------------------------------------------------------------
// Roof, chimney, deck fittings
// ---------------------------------------------------------------------------

module roof() {
  translate([roof_rear_edge.x, 0, roof_rear_edge.y]) rotate([0, -roof_slope, 0])
    translate([0, -roof_size.y / 2, -roof_size.z]) rounded_box(roof_size, roof_edge_r);
}

module chimney() {
  r = chimney_d / 2;
  cap_r = chimney_cap_d / 2;
  translate([chimney_x, 0, 0]) rotate_extrude()
    polygon([[0, chimney_base_z], [r, chimney_base_z], [r, chimney_cap_z - chimney_flare], [cap_r, chimney_cap_z],
             [cap_r, chimney_top_z], [0, chimney_top_z]]);
}

module cargo_box() {
  hull() {
    b = cargo_box_base;
    t = cargo_box_top;
    translate([0, 0, deck_z - 1]) linear_extrude(eps) polygon(rect(b[0], b[1], b[2]));
    translate([0, 0, cargo_box_top_z - eps]) linear_extrude(eps) polygon(rect(t[0], t[1], t[2]));
  }
}

module rod_holder_axis() {
  translate(rod_holder_base) rotate([0, -rod_holder_tilt, 0]) children();
}

module rod_holder() {
  sink = 1.5;  // into the deck, so the tilted base leaves no gap
  rod_holder_axis() translate([0, 0, -sink]) cylinder(d = rod_holder_d, h = rod_holder_height + sink);
}

module each_side() {
  children();
  mirror([0, 1, 0]) children();
}

module hawsepipe_axis() {
  translate(hawsepipe_centre) aim(hawsepipe_aim) children();
}

module hawsepipes() {
  // Clipped to the hull grown by the flange depth, so the flange follows the hull.
  each_side() intersection() {
    hull_solid(hawsepipe_proud);
    hawsepipe_axis() translate([0, 0, -hawsepipe_inner]) cylinder(d = hawsepipe_d, h = hawsepipe_inner + 3);
  }
}

module name_plate_2d() {
  difference() {
    square(name_plate, center = true);
    offset(delta = -name_plate_border) square(name_plate, center = true);
  }
  inner_length = name_plate.x - 4 * name_plate_border;
  text(stern_text, size = fit_text_size(stern_text, stern_text_size, inner_length), font = font,
       halign = "center", valign = "center");
}

module stern_name_plate() {
  // Drawn behind the transom and clipped to the hull grown by the plate depth.
  intersection() {
    hull_solid(name_plate_proud);
    translate([-20, 0, name_plate_z]) rotate([90, 0, -90]) linear_extrude(15) name_plate_2d();
  }
}

// ---------------------------------------------------------------------------
// Holes that pass through more than one part
// ---------------------------------------------------------------------------

module through_holes() {
  translate([chimney_x, 0, chimney_top_z - chimney_bore_depth])
    cylinder(d = chimney_bore_d, h = chimney_bore_depth + 1);

  translate([cargo_pocket_x - cargo_pocket.x / 2, -cargo_pocket.y / 2, cargo_box_top_z - cargo_pocket.z])
    cube([cargo_pocket.x, cargo_pocket.y, cargo_pocket.z + 1]);

  rod_holder_axis() translate([0, 0, rod_holder_height - rod_bore_depth])
    cylinder(d = rod_bore_d, h = rod_bore_depth + 1);

  each_side() hawsepipe_axis() translate([0, 0, -3]) cylinder(d = hawsepipe_bore_d, h = 6);

  translate([-35, 0, stern_hole_z]) rotate([0, 90, 0])
    cylinder(d = stern_hole_d, h = stern_hole_end_x + 35);

  // Underside text, mirrored so it reads correctly from below.
  translate([bottom_text_x, 0, -eps]) linear_extrude(bottom_text_depth + eps)
    mirror([0, 1, 0])
      text(bottom_text, size = fit_text_size(bottom_text, bottom_text_size, bottom_text_length),
           font = font, halign = "center", valign = "center");
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

scale(model_scale) difference() {
  union() {
    hull_shell();
    bridge();
    roof();
    chimney();
    cargo_box();
    rod_holder();
    hawsepipes();
    stern_name_plate();
  }
  through_holes();
}
