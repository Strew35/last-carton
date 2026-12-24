# LineFence | Is the event set complete?

Review one order line of one SKU against the supplied through-sequence. A split pick or backorder remains on the same line. The expected sequence is 1 through that watermark with no holes. One movement ID may arrive several times in any order, but collapse it only if its full payload is identical. A reused sequence, conflicting retry or missing row stops review. All conclusions assume an accurate watermark. A feed cannot attest to a later movement it has never seen.
