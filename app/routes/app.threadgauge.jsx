import { useLoaderData, useFetcher } from "react-router";
import { authenticate } from "../shopify.server";

export async function loader({ request }) {
  const { admin } = await authenticate.admin(request);

  const response = await admin.graphql(`#graphql
    {
      shop { name myshopifyDomain }
      products(first: 10) {
        edges {
          node {
            id
            title
            handle
            variants(first: 10) {
              edges {
                node {
                  id
                  title
                  sku
                }
              }
            }
          }
        }
      }
    }
  `);

  const { data } = await response.json();

  const storeHandle = (data?.shop?.myshopifyDomain || "").split(".")[0];

  const products = (data?.products?.edges ?? []).map(({ node }) => {
    const numericId = node.id.split("/").pop();
    return {
      id: node.id, // <-- productId (needed for bulk update)
      title: node.title,
      handle: node.handle,
      adminUrl: `https://admin.shopify.com/store/${storeHandle}/products/${numericId}`,
      variants: (node?.variants?.edges ?? []).map(({ node: v }) => ({
        id: v.id, // <-- variantId
        title: v.title,
        sku: v.sku || "",
      })),
    };
  });

  return { shopName: data?.shop?.name ?? "Shop", products };
}

// ✅ NEW: bulk update variant (works in 2026-01)
export async function action({ request }) {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();

  const productId = formData.get("productId")?.toString();
  const variantId = formData.get("variantId")?.toString();

  if (!productId || !variantId) {
    return { ok: false, error: "Missing productId or variantId" };
  }

  const sku = `DEMO-${Date.now()}`;

  try {
    const resp = await admin.graphql(
      `#graphql
      mutation UpdateVariantSku($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkUpdate(productId: $productId, variants: $variants) {
          productVariants {
            id
            title
            sku
            inventoryItem { sku }
          }
          userErrors { field message }
        }
      }`,
      {
        variables: {
          productId,
          variants: [{ id: variantId, inventoryItem: { sku } }],
        },
      }
    );

    const { data } = await resp.json();

    const payload = data?.productVariantsBulkUpdate;
    const userErrors = payload?.userErrors ?? [];

    if (userErrors.length) {
      return { ok: false, error: userErrors.map((e) => e.message).join(", ") };
    }

    const updated = payload?.productVariants?.[0];
    const updatedSku = updated?.inventoryItem?.sku ?? updated?.sku ?? sku;

    return { ok: true, updated: { id: updated?.id ?? variantId, sku: updatedSku } };
  } catch (e) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

export default function ThreadGauge() {
  const { shopName, products } = useLoaderData();

  const fetcher = useFetcher();
  const isUpdating = fetcher.state !== "idle";

  const setDemoSku = (productId, variantId) => {
    fetcher.submit({ productId, variantId }, { method: "POST" });
  };

  return (
    <s-page heading="ThreadGauge">
      <s-section heading={`Hello, ${shopName} 👋`}>
        <s-paragraph>Practice: pulled products/SKUs + can update a missing SKU (bulk mutation).</s-paragraph>

        {fetcher.data?.ok ? (
          <s-paragraph>
            ✅ Updated SKU: <code>{fetcher.data.updated.sku}</code>
            {" "} (refresh page to see it in the list)
          </s-paragraph>
        ) : fetcher.data?.error ? (
          <s-paragraph>⚠️ {fetcher.data.error}</s-paragraph>
        ) : null}
      </s-section>

      <s-section heading="Products (first 10)">
        <div style={{ display: "grid", gap: 12 }}>
          {products.map((p) => (
            <div
              key={p.id}
              style={{
                border: "1px solid #e1e3e5",
                borderRadius: 12,
                padding: 12,
              }}
            >
              <div style={{ fontWeight: 600 }}>
                <a href={p.adminUrl} target="_top" style={{ color: "inherit" }}>
                  {p.title}
                </a>
              </div>
              <div style={{ fontSize: 12, opacity: 0.75 }}>Handle: {p.handle}</div>

              <div style={{ marginTop: 8 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Variants</div>
                <ul style={{ margin: "6px 0 0 18px" }}>
                  {p.variants.map((v) => (
                    <li key={v.id}>
                      {v.title} — <code>{v.sku || "(no SKU)"}</code>
                      {!v.sku ? (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => setDemoSku(p.id, v.id)}
                          style={{ marginLeft: 8 }}
                        >
                          {isUpdating ? "Updating..." : "Set demo SKU"}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      </s-section>
    </s-page>
  );
}
