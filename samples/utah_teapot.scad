/* Utah Teapot — Martin Newell, University of Utah, 1975.
   Classic reduced-height geometry with bottom added, based on the public
   historical control points also used by freeglut (fg_teapot_data.h).
   https://graphics.cs.utah.edu/teapot/
   https://github.com/freeglut/freeglut/blob/master/src/fg_teapot_data.h
   Modified Utah Teapot: solid caps and small joining overlaps for CAD.
   No external dependencies. Units: mm. */

/* [Teapot] */
body_diameter = 60; // maximum diameter of the main bowl
segments = 16; // [4:1:40] Bézier subdivisions per patch direction
show_body = true;
show_lid = true;
show_handle = true;
show_spout = true;

// Cubic Bézier evaluation for either scalar or vector control points.
function bez(p,t) = p[0]*pow(1-t,3) + p[1]*3*t*pow(1-t,2)
                  + p[2]*3*t*t*(1-t) + p[3]*t*t*t;
function sample_chain(curves,n) = concat(
    [for(c=curves,i=[0:n-1]) bez(c,i/n)],
    [curves[len(curves)-1][3]]);
function rot(p,a) = [p[0]*cos(a)-p[1]*sin(a),p[0]*sin(a)+p[1]*cos(a),p[2]];

// A classic teapot quarter-circle uses 0.56 rather than a perfect circle.
// Each profile control point is [radius,z].
function radial_ring(p,n) = [for(q=[0:3],j=[0:n-1])
    rot(bez([[p[0],0,p[1]],[p[0],0.56*p[0],p[1]],
             [0.56*p[0],p[0],p[1]],[0,p[0],p[1]]],j/n),90*q)];

// Closed ring loft. Winding is clockwise viewed from outside, as OpenSCAD expects.
module loft(rings, reverse=false) {
    m=len(rings[0]); k=len(rings);
    pts=[for(r=rings,p=r) p];
    sides=[for(i=[0:k-2],j=[0:m-1]) each
        [[i*m+j,(i+1)*m+j,(i+1)*m+(j+1)%m],
         [i*m+j,(i+1)*m+(j+1)%m,i*m+(j+1)%m]]];
    // Triangulate caps around the average of their perimeter.
    function sumv(a,i=0) = i==len(a) ? [0,0,0] : a[i]+sumv(a,i+1);
    faces=concat(sides,
        [for(j=[0:m-1]) [k*m,j,(j+1)%m]],
        [for(j=[0:m-1]) [k*m+1,(k-1)*m+(j+1)%m,(k-1)*m+j]]);
    polyhedron(points=concat(pts,[sumv(rings[0])/m,sumv(rings[k-1])/m]),
        faces=reverse ? [for(f=faces) [f[2],f[1],f[0]]] : faces,
        convexity=12);
}

body_profile = [
    [[0.0001,0],[1.425,0],[1.5,0.075],[1.5,0.15]],
    [[1.5,0.15],[1.5,0.225],[2,0.45],[2,0.9]],
    [[2,0.9],[2,1.35],[1.75,1.875],[1.5,2.4]],
    [[1.5,2.4],[1.4375,2.53125],[1.3375,2.53125],[1.4,2.4]]
];
// Exact radial control sequence for the upper lid: from rim to knob tip.
// The original knob has a single degenerate intermediate control row.
function lid_rings(n) = concat(
    [for(i=[0:n-1]) radial_ring(bez([[1.3,2.39],[1.3,2.55],[0.4,2.55],[0.2,2.7]],i/n),n)],
    [for(i=[0:n-1]) radial_ring(bez([[0.2,2.7],[0,2.85],[0.8,3.15],[0,3.15]],i/n),n)],
    [radial_ring([0.0001,3.15],n)]);

// Handle and spout: each row is the four control points of one half-section.
handle_rows = [
 [[-1.6,0,2.025],[-1.6,-.3,2.025],[-1.5,-.3,2.25],[-1.5,0,2.25]],
 [[-2.3,0,2.025],[-2.3,-.3,2.025],[-2.5,-.3,2.25],[-2.5,0,2.25]],
 [[-2.7,0,2.025],[-2.7,-.3,2.025],[-3,-.3,2.25],[-3,0,2.25]],
 [[-2.7,0,1.8],[-2.7,-.3,1.8],[-3,-.3,1.8],[-3,0,1.8]],
 [[-2.7,0,1.575],[-2.7,-.3,1.575],[-3,-.3,1.35],[-3,0,1.35]],
 [[-2.5,0,1.125],[-2.5,-.3,1.125],[-2.65,-.3,.9375],[-2.65,0,.9375]],
 [[-2,0,.9],[-2,-.3,.9],[-1.9,-.3,.6],[-1.9,0,.6]]
];
spout_rows = [
 [[1.7,0,1.425],[1.7,-.66,1.425],[1.7,-.66,.6],[1.7,0,.6]],
 [[2.6,0,1.425],[2.6,-.66,1.425],[3.1,-.66,.825],[3.1,0,.825]],
 [[2.3,0,2.1],[2.3,-.25,2.1],[2.4,-.25,2.025],[2.4,0,2.025]],
 [[2.7,0,2.4],[2.7,-.25,2.4],[3.3,-.25,2.4],[3.3,0,2.4]],
 [[2.8,0,2.475],[2.8,-.25,2.475],[3.525,-.25,2.49375],[3.525,0,2.49375]],
 [[2.9,0,2.475],[2.9,-.15,2.475],[3.45,-.15,2.5125],[3.45,0,2.5125]],
 [[2.8,0,2.4],[2.8,-.15,2.4],[3.2,-.15,2.4],[3.2,0,2.4]]
];
function mirror_y(p)=[p[0],-p[1],p[2]];
function ring(row,n)=concat([for(j=[0:n-1]) bez(row,j/n)],
    [for(j=[0:n-1]) mirror_y(bez(row,1-j/n))]);
function patch_row(rows,start,t)=[for(j=[0:3]) bez([for(i=[0:3]) rows[start+i][j]],t)];
function tube_rings(rows,n)=concat([for(s=[0,3],i=[0:n-1]) ring(patch_row(rows,s,i/n),n)], [ring(rows[6],n)]);
function shift_ring(r,v)=[for(p=r) p+v];
module teapot(diameter=body_diameter,n=segments) {
    scale(diameter/4) union() {
        if(show_body) loft([for(p=sample_chain(body_profile,n)) radial_ring(p,n)]);
        if(show_lid) loft(lid_rings(n));
        if(show_handle) {
            r=tube_rings(handle_rows,n);
            loft(concat([shift_ring(r[0],[.25,0,0])],r,
                         [shift_ring(r[len(r)-1],[.25,0,0])]),true);
        }
        if(show_spout) {
            r=tube_rings(spout_rows,n);
            loft(concat([shift_ring(r[0],[-.25,0,0])],r),true);
        }
    }
}
teapot();

/* FreeGLUT data notice:
 * Permission is hereby granted, free of charge, to any person obtaining a
 * copy of this software and associated documentation files (the "Software"),
 * to deal in the Software without restriction, including without limitation
 * the rights to use, copy, modify, merge, publish, distribute, sublicense,
 * and/or sell copies of the Software, and to permit persons to whom the
 * Software is furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included
 * in all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
 * OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
 * PAWEL W. OLSZTA BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 * IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
 * CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
