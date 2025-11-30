// server.js
const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");
const path = require("path");

const app = express();
const PORT = 3000;

// Configuración de la conexión a la base de datos
const pool = mysql.createPool({
  host: "localhost",
  user: "root",
  password: "",
  database: "restaurante_digital",
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public"))); 

// Menú de productos (¡SNACKS INCLUIDOS!)
const menu = [
  { id: 1, nombre: "🍔 Hamburguesa clásica", precio: 80, tipo: "comida" },
  { id: 2, nombre: "🍟 Papas fritas", precio: 35, tipo: "comida" },
  { id: 3, nombre: "🥤 Refresco cola", precio: 25, tipo: "bebida" },
  { id: 4, nombre: "🌭 Hot dog", precio: 50, tipo: "comida" },
  { id: 5, nombre: "🥛 Malteada vainilla", precio: 60, tipo: "bebida" },
  { id: 6, nombre: "🍕 Pizza pepperoni", precio: 120, tipo: "comida" },
  { id: 7, nombre: "🥗 Ensalada César", precio: 70, tipo: "comida" },
  { id: 8, nombre: "🍣 Sushi roll", precio: 150, tipo: "comida" },
  { id: 9, nombre: "🍹 Mojito", precio: 90, tipo: "bebida" },
  { id:10, nombre: "🍩 Donas", precio: 40, tipo: "postres" }, 
  { id:11, nombre: "🍺 Cerveza artesanal", precio: 55, tipo: "bebida" },
  { id:12, nombre: "🥪 Sandwich", precio: 60, tipo: "comida" },
  { id:13, nombre: "🍫 Chocolate caliente", precio: 30, tipo: "bebida" },
  { id:14, nombre: "🍤 Camarones empanizados", precio: 130, tipo: "comida" },
  { id:15, nombre: "🍷 Vino tinto", precio: 120, tipo: "bebida" },
  { id:16, nombre: "🧁 Cupcake", precio: 35, tipo: "postres" }, 
  { id:17, nombre: "🥂 Champagne", precio: 200, tipo: "bebida" },
  { id:18, nombre: "🍝 Espagueti bolognesa", precio: 110, tipo: "comida" },
  { id:19, nombre: "🫖 Té verde", precio: 25, tipo: "bebida" },
  { id:20, nombre: "🍛 Curry de pollo", precio: 125, tipo: "comida" },
  { id:21, nombre: "🧃 Jugo natural", precio: 30, tipo: "bebida" },
  { id:22, nombre: "🌰 Mix de Nueces", precio: 45, tipo: "snacks" },
  { id:23, nombre: "🍿 Palomitas de Caramelo", precio: 30, tipo: "snacks" },
  { id:24, nombre: "🥨 Pretzels Salados", precio: 40, tipo: "snacks" }
];

app.get("/api/menu", (req, res) => res.json(menu));

// RUTA POST /api/orden (Registro de orden)
app.post("/api/orden", async (req, res) => {
  const { mesa, items } = req.body;
  if (!mesa || !Array.isArray(items) || items.length === 0)
    return res.status(400).json({ status:"error", message:"Faltan datos" });

  let subtotal = 0;
  const detalleItems = [];

  for (const item of items){
    // Soportar frontend que mande `cantidad` o `qty`
    const cantidad = Number(item.cantidad ?? item.qty ?? 0);
    const producto = menu.find(p => p.id === Number(item.id));
    if(!producto) return res.status(400).json({status:"error", message:`Producto id ${item.id} no existe`});
    if(cantidad<=0) return res.status(400).json({status:"error", message:`Cantidad inválida para id ${item.id}`});
    const importe = producto.precio*cantidad;
    subtotal += importe;
    detalleItems.push({ nombre: producto.nombre, precio: producto.precio, cantidad, importe });
  }

  const iva = +(subtotal*0.16).toFixed(2);
  const total = +(subtotal+iva).toFixed(2);

  let conn;
  try{
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [result] = await conn.execute(
      "INSERT INTO ordenes (mesa, subtotal, iva, total, estado) VALUES (?,?,?,?,?)",
      [mesa, subtotal, iva, total, "en cocina"]
    );
    const ordenId = result.insertId;

    for(const it of detalleItems){
      await conn.execute(
        "INSERT INTO orden_items (orden_id, producto, precio, cantidad, importe) VALUES (?,?,?,?,?)",
        [ordenId,it.nombre,it.precio,it.cantidad,it.importe]
      );
    }
    await conn.commit();
    res.json({status:"ok", message:"Orden registrada", orden:{id:ordenId, mesa, items:detalleItems, subtotal, iva, total, estado:"en cocina"}});
  }catch(err){
    if(conn) await conn.rollback();
    console.error("🛑 ERROR AL REGISTRAR ORDEN:", err);
    res.status(500).json({status:"error", message:"Error interno al registrar la orden."});
  }finally{
    if(conn) conn.release();
  }
});

// RUTA GET /api/ordenes (Consulta de órdenes recientes activas)
app.get("/api/ordenes", async (req,res)=>{
  try{
    const [rows] = await pool.query(
        "SELECT id, mesa, subtotal, iva, total, estado, CONCAT(DATE(creada_en), ' ', TIME(creada_en)) AS creada_en FROM ordenes WHERE estado != 'cerrada' ORDER BY creada_en DESC LIMIT 10" 
    );
    
    for(const r of rows){
        r.total = parseFloat(r.total); 
        r.subtotal = parseFloat(r.subtotal);
        r.iva = parseFloat(r.iva);

        const [items] = await pool.query("SELECT producto, cantidad FROM orden_items WHERE orden_id=?", [r.id]);
        r.items = items;
    }
    res.json(rows);
  }catch(err){
    console.error("🛑 ERROR AL OBTENER ÓRDENES PARA LISTA:", err);
    res.status(500).json({status:"error", message:"Error en la DB al intentar leer las órdenes."});
  }
});

// RUTA PUT /api/ordenes/:id/estado (Actualiza el estado de la orden)
app.put("/api/ordenes/:id/estado", async (req, res) => {
    const ordenId = req.params.id;
    const { nuevoEstado } = req.body;

    const estadosValidos = ["en cocina", "servida", "cerrada"]; 
    if (!estadosValidos.includes(nuevoEstado)) {
        return res.status(400).json({ status: "error", message: "Estado inválido." });
    }

    try {
        const [result] = await pool.query(
            "UPDATE ordenes SET estado = ? WHERE id = ?",
            [nuevoEstado, ordenId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ status: "error", message: "Orden no encontrada." });
        }

        res.json({ status: "ok", message: `Estado de orden ${ordenId} actualizado a: ${nuevoEstado}` });
    } catch (err) {
        console.error("🛑 ERROR AL ACTUALIZAR ESTADO DE ORDEN:", err);
        res.status(500).json({ status: "error", message: "Error interno al actualizar el estado." });
    }
});

// RUTAS DE GRÁFICAS (mantengo la tuya)
app.get("/graficas", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "graficas.html"));
});

app.get("/api/datos-grafica", async (req, res) => {
    try{
        const [rows] = await pool.query("SELECT id FROM ordenes");
        const ordenesConItems = [];

        for(const r of rows){
            const [items] = await pool.query("SELECT producto, cantidad FROM orden_items WHERE orden_id=?", [r.id]);
            if (items.length > 0) {
                 ordenesConItems.push({ items: items });
            }
        }

        const productosData = {}; 
        ordenesConItems.forEach(o=>{
            o.items.forEach(i => {
                const nombreProducto = i.producto; 
                productosData[nombreProducto] = (productosData[nombreProducto] || 0) + Number(i.cantidad); 
            });
        });

        const dataArray = Object.keys(productosData).map(key => ({
            label: key,
            cantidad: productosData[key]
        })).sort((a, b) => b.cantidad - a.cantidad); 

        res.json(dataArray);

    }catch(err){
        console.error("🛑 ERROR AL OBTENER DATOS DE GRÁFICA:", err);
        res.status(500).json({status:"error", message:"Error al procesar datos para la gráfica."});
    }
});

app.listen(PORT, ()=>console.log(`Servidor de pedidos Premium corriendo en http://localhost:${PORT}`));











