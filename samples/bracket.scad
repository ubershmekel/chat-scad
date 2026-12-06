// A small mounting bracket. All dimensions are in millimeters.
$fn = 48;
difference() {
  union() {
    cube([50, 30, 5]);
    cube([50, 5, 30]);
  }
  for (x = [10, 40]) {
    translate([x, 18, -1]) cylinder(h = 7, d = 5);
    translate([x, 6, 18]) rotate([90, 0, 0]) cylinder(h = 7, d = 5);
  }
}
